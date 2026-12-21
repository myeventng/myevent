// Update your existing app/api/payment/webhook/route.ts to handle both regular orders and vote orders
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { completeOrder } from "@/actions/order.actions";
import { verifyVotePayment } from "@/actions/voting-contest.actions";
import { getCachedSetting } from "@/lib/platform-settings";
import crypto from "crypto";
import { isGenerationReference, settleFromWebhook } from "@/lib/ticket-generation/paystack";
import { processNextPart } from "@/lib/ticket-generation/service";

// Big orders create hundreds of tickets and send several emails; 60s is the limit every Vercel plan allows.
export const maxDuration = 60;

export async function POST(request: NextRequest) {
  try {
    const body = await request.text();
    const signature = request.headers.get("x-paystack-signature");

    if (!signature) {
      return NextResponse.json({ error: "No signature" }, { status: 400 });
    }

    // Verify webhook signature
    const paystackSecretKey =
      (await getCachedSetting("financial.paystackSecretKey")) ||
      process.env.PAYSTACK_SECRET_KEY;
    if (!paystackSecretKey) {
      return NextResponse.json(
        { error: "Configuration error" },
        { status: 500 },
      );
    }

    // HMAC over the RAW body, compared in constant time.
    const hash = crypto
      .createHmac("sha512", paystackSecretKey)
      .update(body)
      .digest("hex");
    const a = Buffer.from(hash, "utf8");
    const b = Buffer.from(signature, "utf8");
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
    }

    const webhookData = JSON.parse(body);
    const { event, data } = webhookData;

    console.log(`Webhook received: ${event} for reference: ${data?.reference}`);

    // Physical-ticket generation fee (paid to the platform account). Amount, currency and
    // status are verified and the PENDING→COMPLETED transition is exactly-once (idempotent).
    if ((event === "charge.success" || event === "charge.failed") && data?.reference && (await isGenerationReference(data.reference))) {
      const settled = await settleFromWebhook({
        reference: data.reference,
        status: event === "charge.success" ? String(data.status ?? "success") : "failed",
        amount: Number(data.amount),
        currency: String(data.currency ?? "NGN"),
      });
      if (settled.ok && !settled.alreadyProcessed) {
        // Kick off the first chunk; the UI poller and the cron route finish the rest.
        void processNextPart(settled.batchId).catch((e) => console.error("Generation kick-off failed:", e));
      }
      return NextResponse.json({ status: settled.ok ? "success" : settled.reason.toLowerCase() });
    }

    // Handle successful payment
    if (event === "charge.success" && data?.reference) {
      // First, check if it's a vote order
      const voteOrder = await prisma.voteOrder.findUnique({
        where: { paystackId: data.reference },
        select: { id: true, paymentStatus: true, totalAmount: true },
      });

      if (voteOrder) {
        // Handle vote order payment
        if (voteOrder.paymentStatus === "COMPLETED") {
          return NextResponse.json({ status: "already_completed" });
        }

        // Verify amount
        const expectedKobo = Math.round(voteOrder.totalAmount * 100);
        const paidKobo = data.amount;

        if (paidKobo !== expectedKobo) {
          console.error(
            `Vote webhook: Amount mismatch - expected ${expectedKobo}, got ${paidKobo}`,
          );
          return NextResponse.json({ status: "amount_mismatch" });
        }

        // Verify the vote payment
        const result = await verifyVotePayment({
          voteOrderId: voteOrder.id,
          paystackReference: data.reference,
          paystackData: data,
        });

        if (result.success) {
          console.log(
            `Vote webhook: Order ${voteOrder.id} completed successfully`,
          );
          return NextResponse.json({ status: "success" });
        } else {
          console.error(
            `Vote webhook: Failed to verify payment for order ${voteOrder.id}:`,
            result.message,
          );
          return NextResponse.json({
            status: "verification_failed",
            error: result.message,
          });
        }
      } else {
        // Handle regular ticket order
        const order = await prisma.order.findUnique({
          where: { paystackId: data.reference },
          select: { id: true, paymentStatus: true, totalAmount: true },
        });

        if (!order) {
          console.error(
            `Webhook: Order not found for reference: ${data.reference}`,
          );
          return NextResponse.json({ status: "order_not_found" });
        }

        if (order.paymentStatus === "COMPLETED") {
          return NextResponse.json({ status: "already_completed" });
        }

        // Verify amount
        const expectedKobo = Math.round(order.totalAmount * 100);
        const paidKobo = data.amount;

        if (paidKobo !== expectedKobo) {
          console.error(
            `Webhook: Amount mismatch - expected ${expectedKobo}, got ${paidKobo}`,
          );
          return NextResponse.json({ status: "amount_mismatch" });
        }

        // Complete the order
        const result = await completeOrder(order.id, data.reference);

        if (result.success) {
          console.log(`Webhook: Order ${order.id} completed successfully`);
          return NextResponse.json({ status: "success" });
        } else {
          console.error(
            `Webhook: Failed to complete order ${order.id}:`,
            result.message,
          );
          // A temporary failure on a PAID order (e.g. a database timeout while creating tickets): answer with
          // an error status so Paystack retries the webhook later instead of treating it as delivered.
          return NextResponse.json(
            {
              status: "completion_failed",
              error: result.message,
            },
            { status: result.retryable ? 503 : 200 },
          );
        }
      }
    }

    // Handle failed payment
    if (event === "charge.failed" && data?.reference) {
      // Try to update vote order first
      const voteOrderUpdate = await prisma.voteOrder
        .update({
          where: { paystackId: data.reference },
          data: { paymentStatus: "FAILED" },
        })
        .catch(() => null);

      if (!voteOrderUpdate) {
        // If not a vote order, try regular order
        await prisma.order
          .update({
            where: { paystackId: data.reference },
            data: { paymentStatus: "FAILED" },
          })
          .catch(() => {}); // Ignore errors for failed orders
      }
    }

    return NextResponse.json({ status: "success" });
  } catch (error) {
    console.error("Webhook processing error:", error);
    return NextResponse.json({ status: "error" }, { status: 500 });
  }
}

async function handleChargeFailed(data: any) {
  try {
    const { reference } = data;

    // Try vote order first
    const voteOrder = await prisma.voteOrder.findUnique({
      where: { paystackId: reference },
    });

    if (voteOrder && voteOrder.paymentStatus === "PENDING") {
      await prisma.voteOrder.update({
        where: { id: voteOrder.id },
        data: { paymentStatus: "FAILED" },
      });

      console.log(`Vote order ${voteOrder.id} marked as failed`);
      return;
    }

    // Try regular order
    const order = await prisma.order.findUnique({
      where: { paystackId: reference },
    });

    if (order && order.paymentStatus === "PENDING") {
      await prisma.order.update({
        where: { id: order.id },
        data: { paymentStatus: "FAILED" },
      });

      console.log(`Order ${order.id} marked as failed`);
    }
  } catch (error) {
    console.error("Error handling charge failed:", error);
  }
}

async function handleRefundProcessed(data: any) {
  try {
    const { transaction } = data;

    // Try vote order refund first
    const voteOrder = await prisma.voteOrder.findUnique({
      where: { paystackId: transaction.reference },
    });

    if (voteOrder) {
      await prisma.voteOrder.update({
        where: { id: voteOrder.id },
        data: {
          paymentStatus: "REFUNDED",
          // Note: For vote orders, we might not want to return votes to inventory
          // as they may have already been used
        },
      });

      console.log(`Vote order refund processed for order ${voteOrder.id}`);
      return;
    }

    // Handle regular order refund
    const order = await prisma.order.findUnique({
      where: { paystackId: transaction.reference },
      include: { tickets: true },
    });

    if (order) {
      await prisma.$transaction(async (tx) => {
        // Update order status
        await tx.order.update({
          where: { id: order.id },
          data: {
            paymentStatus: "REFUNDED",
            refundStatus: "PROCESSED",
          },
        });

        // Update tickets status
        await tx.ticket.updateMany({
          where: { orderId: order.id },
          data: { status: "REFUNDED" },
        });

        // Return ticket quantities to inventory
        const ticketCounts = await tx.ticket.groupBy({
          by: ["ticketTypeId"],
          where: { orderId: order.id },
          _count: true,
        });

        for (const count of ticketCounts) {
          await tx.ticketType.update({
            where: { id: count.ticketTypeId },
            data: { quantity: { increment: count._count } },
          });
        }
      });

      console.log(`Refund processed for order ${order.id}`);
    }
  } catch (error) {
    console.error("Error handling refund processed:", error);
  }
}
