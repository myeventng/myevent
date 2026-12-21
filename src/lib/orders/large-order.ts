// Shared by the booking form, the success page and the email service. Pure and client-safe.

/** Tickets per email. Orders bigger than this are emailed in several parts. */
export const EMAIL_BATCH_SIZE = 10;
/** From this many tickets the buyer is shown the large-order guidance. */
export const LARGE_ORDER_THRESHOLD = 10;

export const isLargeOrder = (quantity: number) => quantity >= LARGE_ORDER_THRESHOLD;

export const emailPartsFor = (quantity: number) =>
  quantity <= 0 ? 0 : Math.ceil(quantity / EMAIL_BATCH_SIZE);

/** True while a paid order is still waiting for some of its tickets. */
export function ticketsStillProcessing(order: { paymentStatus: string; quantity: number; ticketCount: number }) {
  return order.paymentStatus !== 'COMPLETED' || order.ticketCount < order.quantity;
}
