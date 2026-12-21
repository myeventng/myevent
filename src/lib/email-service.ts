// src/lib/email-service.ts
// Ticket + event-notification emails routed through the universal provider.

import QRCode from "qrcode";
import { TicketEmailTemplate } from "@/components/email/ticket-template";
import { EventNotificationTemplate } from "@/components/email/event-notification-template";
import { render } from "@react-email/render";
import {
  EventApprovalEmail,
  EventRejectionEmail,
  TicketPurchaseEmail,
  RefundProcessedEmail,
  EventCancellationEmail,
  WaitingListEmail,
  PayoutEmail,
} from "./notification-template";
import { sendEmail, emailErrorMessage } from "./email/email-provider";
import { buildTicketPdfBuffer } from "./ticket-pdf";
import { EMAIL_BATCH_SIZE } from "./orders/large-order";

// ─── Types ────────────────────────────────────────────────────────────────────

interface EmailService {
  sendTicketEmail: (order: any, tickets: any[]) => Promise<void>;
  sendEventNotification: (
    recipient: string,
    event: any,
    type: "approved" | "rejected" | "cancelled" | "tickets_available",
  ) => Promise<void>;
  sendWaitingListNotification: (recipient: string, event: any) => Promise<void>;
  sendRefundNotification: (recipient: string, order: any) => Promise<void>;
}

// ─── Implementation ───────────────────────────────────────────────────────────

/** One email carries at most this many tickets (QR codes in the body + one PDF each). */
export const TICKET_EMAIL_BATCH_SIZE = EMAIL_BATCH_SIZE;

class UniversalEmailService implements EmailService {
  async sendTicketEmail(order: any, tickets: any[]): Promise<void> {
    if (!order || !tickets || tickets.length === 0) {
      throw new Error("Invalid order or tickets data for email");
    }

    // Small orders: one email, exactly as before.
    if (tickets.length <= TICKET_EMAIL_BATCH_SIZE) {
      return this.sendTicketEmailBatch(order, tickets);
    }

    // Large orders (e.g. 100 tickets) would make one enormous email: 100 inline QR codes and 100 PDF
    // attachments, which is slow to build and gets rejected by mail providers. Send it in parts instead.
    // A failed part does not stop the others; the failures are reported together at the end.
    const parts: any[][] = [];
    for (let i = 0; i < tickets.length; i += TICKET_EMAIL_BATCH_SIZE) {
      parts.push(tickets.slice(i, i + TICKET_EMAIL_BATCH_SIZE));
    }
    const failures: string[] = [];
    for (let i = 0; i < parts.length; i++) {
      try {
        await this.sendTicketEmailBatch(order, parts[i], { part: i + 1, parts: parts.length });
      } catch (e) {
        failures.push(`part ${i + 1}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    if (failures.length > 0) {
      throw new Error(
        `${failures.length} of ${parts.length} ticket emails failed (${failures.join("; ")})`,
      );
    }
  }

  private async sendTicketEmailBatch(
    order: any,
    tickets: any[],
    part?: { part: number; parts: number },
  ): Promise<void> {

    const event = order.event || tickets[0]?.ticketType?.event;
    const venue = event?.venue;
    if (!event || !venue)
      throw new Error("Missing event or venue information for ticket email");

    let buyerName: string;
    let buyerEmail: string;

    if (order.buyer) {
      buyerName = order.buyer.name;
      buyerEmail = order.buyer.email;
    } else {
      const notes = JSON.parse(order.purchaseNotes || "{}");
      if (notes.isGuestPurchase && notes.guestEmail && notes.guestName) {
        buyerName = notes.guestName;
        buyerEmail = notes.guestEmail;
      } else {
        throw new Error("Unable to determine recipient for ticket email");
      }
    }

    console.log(`📧 Preparing ticket email for: ${buyerEmail} (${buyerName})`);

    const isGuestOrder = !order.buyer?.id;

    // Generate QR codes (for the email body) and a PDF ticket (as attachment)
    const ticketsWithQR = [];
    const attachments: Array<{
      filename: string;
      content: Buffer;
      contentType: string;
    }> = [];

    for (const ticket of tickets) {
      const qrPayload = JSON.stringify({
        ticketId: ticket.id,
        eventId: event.id,
        ticketCode: ticket.ticketCode,
      });
      const qrCodeData = await QRCode.toDataURL(qrPayload);
      ticketsWithQR.push({ ...ticket, qrCodeData });

      const pdf = await buildTicketPdfBuffer({
        ticket,
        event,
        venue,
        buyerName,
        buyerEmail,
        orderId: order.id,
        quantity: order.quantity ?? tickets.length,
        isGuest: isGuestOrder,
        qrCodeData: qrPayload,
      });

      if (pdf) {
        attachments.push({
          filename: `ticket_${ticket.ticketId || ticket.id}.pdf`,
          content: pdf,
          contentType: "application/pdf",
        });
      }
    }

    // TicketEmailTemplate expects: order, event, venue, tickets, supportEmail, platformName, appUrl
    const html = await render(
      TicketEmailTemplate({
        order,
        tickets: ticketsWithQR,
        event,
        venue,
        supportEmail: process.env.SUPPORT_EMAIL || "support@myevent.com.ng",
        platformName: "MyEvent.com.ng",
        appUrl: process.env.NEXT_PUBLIC_APP_URL || "https://myevent.com.ng",
      }),
    );

    const result = await sendEmail({
      to: buyerEmail,
      subject: `🎟️ Your tickets for ${event.title}${part ? ` (part ${part.part} of ${part.parts})` : ""}`,
      html: typeof html === "string" ? html : await html,
      // If PDF generation failed for every ticket this is empty and the
      // email still goes out with the QR codes in the body.
      attachments: attachments.length > 0 ? attachments : undefined,
      log: {
        type: "ORDER_TICKETS",
        orderId: order.id,
        eventId: event.id,
        eventTitle: event.title,
        ticketIds: tickets.map((t: any) => t.ticketId || t.id),
      },
    });

    if (!result.success) {
      // Surface the failure instead of pretending it was sent
      throw new Error(
        `Ticket email to ${buyerEmail} failed: ${emailErrorMessage(result)}`,
      );
    }

    console.log(`✅ Ticket email sent to ${buyerEmail}`);
  }

  // EventNotificationTemplate expects: event, type (union), appUrl, platformName
  async sendEventNotification(
    recipient: string,
    event: any,
    type: "approved" | "rejected" | "cancelled" | "tickets_available",
  ): Promise<void> {
    const html = await render(
      EventNotificationTemplate({
        event,
        type,
        appUrl: process.env.NEXT_PUBLIC_APP_URL || "https://myevent.com.ng",
        platformName: "MyEvent.com.ng",
      }),
    );
    await sendEmail({
      to: recipient,
      subject: `Event Update: ${event.title}`,
      html: typeof html === "string" ? html : await html,
    });
  }

  // WaitingListEmail expects: userName, eventTitle, eventDate, eventUrl, expiresIn
  async sendWaitingListNotification(
    recipient: string,
    event: any,
  ): Promise<void> {
    const html = await render(
      WaitingListEmail({
        userName: recipient,
        eventTitle: event.title,
        eventDate: event.startDateTime,
        eventUrl: `${process.env.NEXT_PUBLIC_APP_URL || "https://myevent.com.ng"}/events/${event.slug}`,
        expiresIn: "24 hours",
      }),
    );
    await sendEmail({
      to: recipient,
      subject: `🎫 Tickets available for ${event.title}`,
      html: typeof html === "string" ? html : await html,
    });
  }

  // RefundProcessedEmail expects: buyerName, eventTitle, refundAmount, orderId, accountUrl
  async sendRefundNotification(recipient: string, order: any): Promise<void> {
    const html = await render(
      RefundProcessedEmail({
        buyerName: order.buyer?.name || "Customer",
        eventTitle: order.event?.title || "Event",
        refundAmount: order.totalAmount,
        orderId: order.id,
        accountUrl: `${process.env.NEXT_PUBLIC_APP_URL || "https://myevent.com.ng"}/dashboard/tickets`,
      }),
    );
    await sendEmail({
      to: recipient,
      subject: "💸 Your refund has been processed",
      html: typeof html === "string" ? html : await html,
    });
  }

  // ── Notification helpers ───────────────────────────────────────────────────

  // EventApprovalEmail expects: eventTitle, eventDate, eventUrl, organizerName
  async sendEventApproval(email: string, event: any) {
    const html = await render(
      EventApprovalEmail({
        eventTitle: event.title,
        eventDate: event.startDateTime,
        eventUrl: `${process.env.NEXT_PUBLIC_APP_URL}/events/${event.slug}`,
        organizerName: event.user.name,
      }),
    );
    return sendEmail({
      to: email,
      subject: `🎉 Your event "${event.title}" has been approved!`,
      html: typeof html === "string" ? html : await html,
    });
  }

  // EventRejectionEmail expects: eventTitle, organizerName, rejectionReason, editUrl
  async sendEventRejection(email: string, event: any, rejectionReason: string) {
    const html = await render(
      EventRejectionEmail({
        eventTitle: event.title,
        organizerName: event.user.name,
        rejectionReason,
        editUrl: `${process.env.NEXT_PUBLIC_APP_URL}/dashboard/events/${event.id}/edit`,
      }),
    );
    return sendEmail({
      to: email,
      subject: `Event "${event.title}" was not approved`,
      html: typeof html === "string" ? html : await html,
    });
  }

  // TicketPurchaseEmail expects: buyerName, eventTitle, eventDate, eventLocation, quantity, totalAmount, orderId, ticketsUrl
  async sendTicketPurchaseConfirmation(email: string, order: any) {
    const html = await render(
      TicketPurchaseEmail({
        buyerName: order.buyer?.name || "Customer",
        eventTitle: order.event?.title || "Event",
        eventDate: order.event?.startDateTime || "",
        eventLocation: order.event?.venue?.name || "",
        quantity: order.quantity || 1,
        totalAmount: order.totalAmount,
        orderId: order.id,
        ticketsUrl: `${process.env.NEXT_PUBLIC_APP_URL}/dashboard/tickets`,
      }),
    );
    return sendEmail({
      to: email,
      subject: "🎟️ Purchase Confirmed!",
      html: typeof html === "string" ? html : await html,
    });
  }

  // PayoutEmail expects: organizerName, payoutAmount, periodStart, periodEnd, dashboardUrl, eventsSold, ticketsSold
  async sendPayoutNotification(email: string, payout: any) {
    const html = await render(
      PayoutEmail({
        organizerName: payout.organizer?.name || "Organizer",
        payoutAmount: payout.netAmount,
        periodStart: payout.periodStart,
        periodEnd: payout.periodEnd,
        dashboardUrl: `${process.env.NEXT_PUBLIC_APP_URL}/dashboard`,
        eventsSold: payout.eventsSold || 0,
        ticketsSold: payout.ticketsSold || 0,
      }),
    );
    return sendEmail({
      to: email,
      subject: "💰 Payout Processed",
      html: typeof html === "string" ? html : await html,
    });
  }

  // EventCancellationEmail expects: attendeeName, eventTitle, eventDate, cancellationReason?, refundAmount, supportUrl
  async sendEventCancellation(
    email: string,
    event: any,
    attendeeName?: string,
    refundAmount?: number,
  ) {
    const html = await render(
      EventCancellationEmail({
        attendeeName: attendeeName || "Attendee",
        eventTitle: event.title,
        eventDate: event.startDateTime,
        cancellationReason: event.cancellationReason,
        refundAmount: refundAmount || 0,
        supportUrl: `${process.env.NEXT_PUBLIC_APP_URL}/support`,
      }),
    );
    return sendEmail({
      to: email,
      subject: `Event Cancelled: ${event.title}`,
      html: typeof html === "string" ? html : await html,
    });
  }
}

export const emailService = new UniversalEmailService();
export default emailService;
