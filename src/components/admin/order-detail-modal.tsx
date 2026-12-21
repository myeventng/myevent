// src/components/admin/order-detail-modal.tsx
'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { format } from 'date-fns';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { Textarea } from '@/components/ui/textarea';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { toast } from 'sonner';
import {
  User,
  Mail,
  Calendar,
  MapPin,
  CreditCard,
  Receipt,
  CheckCircle,
  XCircle,
  AlertCircle,
  Clock,
  DollarSign,
  Phone,
  Ticket,
  Download,
  Copy,
  ExternalLink,
  FileText,
  Users,
  Hash,
  Tag,
} from 'lucide-react';
import { PaymentStatus, RefundStatus } from '@/generated/prisma';

interface OrderDetailModalProps {
  order: any;
  isOpen: boolean;
  onClose: () => void;
  onRefundAction?: (orderId: string, approve: boolean, notes?: string) => void;
  userRole: string;
  userSubRole: string;
  isOrganizerView?: boolean;
}


const getGuestInfo = (order: any) => {
  if (order.buyer) {
    return null; // Not a guest purchase
  }

  // Check if order has guestInfo property (from enhanced data)
  if (order.guestInfo) {
    return order.guestInfo;
  }

  // Try to parse from purchaseNotes
  try {
    const purchaseData = JSON.parse(order.purchaseNotes || '{}');
    if (purchaseData.isGuestPurchase) {
      return {
        name: purchaseData.guestName || 'Guest User',
        email: purchaseData.guestEmail || 'No email',
        phone: purchaseData.guestPhone || null,
      };
    }
  } catch (error) {
    console.error('Failed to parse guest info:', error);
  }

  return null;
};

// Helper to get customer info (guest or registered)
const getCustomerInfo = (order: any) => {
  const guestInfo = getGuestInfo(order);

  if (guestInfo) {
    return {
      name: guestInfo.name,
      email: guestInfo.email,
      phone: guestInfo.phone,
      isGuest: true,
    };
  }

  return {
    name: order.buyer?.name || 'Unknown',
    email: order.buyer?.email || 'Unknown',
    phone: order.buyer?.phone || null,
    isGuest: false,
  };
};

export function OrderDetailModal({
  order,
  isOpen,
  onClose,
  onRefundAction,
  userRole,
  userSubRole,
  isOrganizerView = false,
}: OrderDetailModalProps) {
  const [refundNotes, setRefundNotes] = useState('');
  const router = useRouter();
  const [isProcessing, setIsProcessing] = useState(false);
  const customerInfo = getCustomerInfo(order);

  // Format currency
  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat('en-NG', {
      style: 'currency',
      currency: 'NGN',
    }).format(amount);
  };

  // Get payment status badge
  const getPaymentStatusBadge = (status: PaymentStatus) => {
    const variants = {
      PENDING: { variant: 'secondary' as const, text: 'Pending', icon: Clock },
      COMPLETED: {
        variant: 'default' as const,
        text: 'Completed',
        icon: CheckCircle,
      },
      FAILED: {
        variant: 'destructive' as const,
        text: 'Failed',
        icon: XCircle,
      },
      REFUNDED: {
        variant: 'outline' as const,
        text: 'Refunded',
        icon: AlertCircle,
      },
    };

    const config = variants[status] || variants.PENDING;
    const Icon = config.icon;

    return (
      <Badge variant={config.variant} className="flex items-center gap-1">
        <Icon className="w-3 h-3" />
        {config.text}
      </Badge>
    );
  };

  // Get refund status badge
  const getRefundStatusBadge = (status: RefundStatus | null) => {
    if (!status) return null;

    const variants = {
      INITIATED: {
        variant: 'secondary' as const,
        text: 'Pending',
        icon: Clock,
      },
      PROCESSED: {
        variant: 'default' as const,
        text: 'Processed',
        icon: CheckCircle,
      },
      FAILED: {
        variant: 'destructive' as const,
        text: 'Failed',
        icon: XCircle,
      },
      REJECTED: {
        variant: 'destructive' as const,
        text: 'Rejected',
        icon: XCircle,
      },
    };

    const config = variants[status] || variants.INITIATED;
    const Icon = config.icon;

    return (
      <Badge variant={config.variant} className="flex items-center gap-1">
        <Icon className="w-3 h-3" />
        Refund {config.text}
      </Badge>
    );
  };

  // Copy to clipboard
  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    toast.success('Copied to clipboard');
  };

  // Handle refund action
  const handleRefundAction = async (approve: boolean) => {
    if (!onRefundAction) return;

    setIsProcessing(true);
    try {
      await onRefundAction(order.id, approve, refundNotes);
      onClose();
    } catch (error) {
      console.error('Error processing refund:', error);
    } finally {
      setIsProcessing(false);
      setRefundNotes('');
    }
  };

  if (!order) return null;

  const isAdmin =
    !isOrganizerView &&
    userRole === 'ADMIN' &&
    ['STAFF', 'SUPER_ADMIN'].includes(userSubRole);

  const orderIsCompleted = order.paymentStatus === 'COMPLETED';

  const canProcessRefund =
    !isOrganizerView &&
    userRole === 'ADMIN' &&
    ['STAFF', 'SUPER_ADMIN'].includes(userSubRole);

  const canInitiateRefund =
    isOrganizerView &&
    order.paymentStatus === 'COMPLETED' &&
    !order.refundStatus;

  // Group tickets by type for better display
  const ticketsByType =
    order.tickets?.reduce((acc: any, ticket: any) => {
      const typeId = ticket.ticketType.id;
      if (!acc[typeId]) {
        acc[typeId] = {
          ticketType: ticket.ticketType,
          tickets: [],
          quantity: 0,
          totalValue: 0,
        };
      }
      acc[typeId].tickets.push(ticket);
      acc[typeId].quantity += 1;
      acc[typeId].totalValue += ticket.ticketType.price;
      return acc;
    }, {}) || {};

  const ticketTypeGroups = Object.values(ticketsByType);

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="max-w-5xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Receipt className="w-5 h-5" />
            Order Details
            {customerInfo.isGuest && (
              <Badge variant="secondary" className="ml-2">
                <User className="w-3 h-3 mr-1" />
                Guest Purchase
              </Badge>
            )}
          </DialogTitle>
          <DialogDescription>
            Complete information about order #{order.id.slice(-8)}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-6">
          {/* Order Summary */}
          <div className="border rounded-lg p-4 bg-gradient-to-br from-blue-50 to-indigo-50">
            <h3 className="font-semibold mb-4 flex items-center gap-2">
              <User className="w-5 h-5 text-blue-600" />
              Customer Information
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Customer Type Badge */}
              <div className="col-span-full">
                {customerInfo.isGuest ? (
                  <div className="flex items-center gap-2 p-3 bg-white rounded-lg border border-blue-200">
                    <Badge variant="secondary" className="flex items-center gap-1">
                      <Users className="w-3 h-3" />
                      Guest Purchase
                    </Badge>
                    <span className="text-sm text-muted-foreground">
                      Customer does not have an account
                    </span>
                  </div>
                ) : (
                  <div className="flex items-center gap-2 p-3 bg-white rounded-lg border border-green-200">
                    <Badge variant="default" className="flex items-center gap-1">
                      <User className="w-3 h-3" />
                      Registered User
                    </Badge>
                    <span className="text-sm text-muted-foreground">
                      Account holder
                    </span>
                  </div>
                )}
              </div>

              {/* Customer Name */}
              <div className="p-3 bg-white rounded-lg">
                <div className="flex items-center gap-2 mb-1">
                  <User className="w-4 h-4 text-muted-foreground" />
                  <span className="text-sm font-medium text-muted-foreground">
                    Full Name
                  </span>
                </div>
                <p className="text-base font-semibold">{customerInfo.name}</p>
              </div>

              {/* Customer Email */}
              <div className="p-3 bg-white rounded-lg">
                <div className="flex items-center gap-2 mb-1">
                  <Mail className="w-4 h-4 text-muted-foreground" />
                  <span className="text-sm font-medium text-muted-foreground">
                    Email Address
                  </span>
                </div>
                <p className="text-base font-semibold break-all">
                  {customerInfo.email}
                </p>
                <button
                  onClick={() => window.open(`mailto:${customerInfo.email}`, '_blank')}
                  className="text-sm text-blue-600 hover:underline mt-1"
                >
                  Send Email
                </button>
              </div>

              {/* Customer Phone (if available) */}
              {customerInfo.phone && (
                <div className="p-3 bg-white rounded-lg">
                  <div className="flex items-center gap-2 mb-1">
                    <Phone className="w-4 h-4 text-muted-foreground" />
                    <span className="text-sm font-medium text-muted-foreground">
                      Phone Number
                    </span>
                  </div>
                  <p className="text-base font-semibold">{customerInfo.phone}</p>
                  <button
                    onClick={() => window.open(`tel:${customerInfo.phone}`, '_blank')}
                    className="text-sm text-blue-600 hover:underline mt-1"
                  >
                    Call
                  </button>
                </div>
              )}

              {/* Account Link (for registered users only) */}
              {!customerInfo.isGuest && order.buyer && (
                <div className="p-3 bg-white rounded-lg">
                  <div className="flex items-center gap-2 mb-1">
                    <Hash className="w-4 h-4 text-muted-foreground" />
                    <span className="text-sm font-medium text-muted-foreground">
                      User ID
                    </span>
                  </div>
                  <p className="font-mono font-semibold text-sm">
                    {order.buyer.id}
                  </p>
                  <button
                    onClick={() => window.open(`/admin/dashboard/users/${order.buyer.id}`, '_blank')}
                    className="text-sm text-blue-600 hover:underline mt-1 flex items-center gap-1"
                  >
                    View Profile
                    <ExternalLink className="w-3 h-3" />
                  </button>
                </div>
              )}
            </div>

            {/* Guest Purchase Notice */}
            {customerInfo.isGuest && (
              <div className="mt-4 p-3 bg-blue-100 border border-blue-300 rounded-lg">
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-blue-700 mt-0.5 flex-shrink-0" />
                  <div className="text-sm text-blue-800">
                    <p className="font-semibold mb-1">Guest Purchase Information</p>
                    <ul className="list-disc list-inside space-y-1 text-xs">
                      <li>This customer does not have an account in the system</li>
                      <li>Tickets and receipts were sent to the provided email address</li>
                      <li>Customer cannot access the dashboard or track order history</li>
                      <li>All communication should be via email: {customerInfo.email}</li>
                    </ul>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Event Information Section */}
          <div className="border rounded-lg p-4">
            <h3 className="font-semibold mb-4 flex items-center gap-2">
              <Calendar className="w-5 h-5" />
              Event Information
            </h3>

            <div className="space-y-3">
              <div className="flex items-start gap-3">
                <div className="p-2 bg-purple-100 rounded-lg">
                  <Ticket className="w-4 h-4 text-purple-600" />
                </div>
                <div className="flex-1">
                  <p className="text-sm font-medium text-muted-foreground">Event Title</p>
                  <p className="text-base font-semibold">{order.event.title}</p>
                  <button
                    onClick={() => window.open(`/events/${order.event.slug || order.event.id}`, '_blank')}
                    className="text-sm text-blue-600 hover:underline mt-1 flex items-center gap-1"
                  >
                    View Event
                    <ExternalLink className="w-3 h-3" />
                  </button>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <div className="p-2 bg-green-100 rounded-lg">
                  <Calendar className="w-4 h-4 text-green-600" />
                </div>
                <div className="flex-1">
                  <p className="text-sm font-medium text-muted-foreground">Event Date & Time</p>
                  <p className="text-base font-semibold">
                    {format(new Date(order.event.startDateTime), 'PPP')}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {format(new Date(order.event.startDateTime), 'p')} -
                    {format(new Date(order.event.endDateTime), 'p')}
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <div className="p-2 bg-orange-100 rounded-lg">
                  <MapPin className="w-4 h-4 text-orange-600" />
                </div>
                <div className="flex-1">
                  <p className="text-sm font-medium text-muted-foreground">Venue</p>
                  <p className="text-base font-semibold">{order.event.venue.name}</p>
                  {order.event.venue.address && (
                    <p className="text-sm text-muted-foreground">{order.event.venue.address}</p>
                  )}
                  {order.event.venue.city && (
                    <p className="text-sm text-muted-foreground">
                      {order.event.venue.city.name}, {order.event.venue.city.state}
                    </p>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Payment & Status Information */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="border rounded-lg p-4">
              <h3 className="font-semibold mb-3 flex items-center gap-2">
                <CreditCard className="w-4 h-4" />
                Payment Information
              </h3>
              <div className="space-y-3">
                <div className="flex justify-between items-center">
                  <span className="text-sm text-muted-foreground">
                    Payment Status
                  </span>
                  {getPaymentStatusBadge(order.paymentStatus)}
                </div>
                {order.refundStatus && (
                  <div className="flex justify-between items-center">
                    <span className="text-sm text-muted-foreground">
                      Refund Status
                    </span>
                    {getRefundStatusBadge(order.refundStatus)}
                  </div>
                )}
                <Separator />
                <div className="flex justify-between items-center">
                  <span className="text-sm text-muted-foreground">
                    Subtotal
                  </span>
                  <span className="text-sm">
                    {formatCurrency(order.totalAmount)}
                  </span>
                </div>
                {order.platformFee > 0 && (
                  <div className="flex justify-between items-center">
                    <span className="text-sm text-muted-foreground">
                      Platform Fee
                    </span>
                    <span className="text-sm">
                      {formatCurrency(order.platformFee)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between items-center font-semibold">
                  <span className="text-sm">Total Amount</span>
                  <span className="text-sm">
                    {formatCurrency(order.totalAmount)}
                  </span>
                </div>
              </div>
            </div>

            <div className="border rounded-lg p-4">
              <h3 className="font-semibold mb-3 flex items-center gap-2">
                <FileText className="w-4 h-4" />
                Order Summary
              </h3>
              <div className="space-y-2">
                <div className="flex justify-between items-center">
                  <span className="text-sm text-muted-foreground">
                    Total Tickets
                  </span>
                  <span className="text-sm font-medium">{order.quantity}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-sm text-muted-foreground">
                    Ticket Types
                  </span>
                  <span className="text-sm">{ticketTypeGroups.length}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-sm text-muted-foreground">
                    Generated Tickets
                  </span>
                  <span className="text-sm">{order.tickets?.length || 0}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Ticket Type Breakdown */}
          {ticketTypeGroups.length > 0 && (
            <div className="border rounded-lg p-4">
              <h3 className="font-semibold mb-3 flex items-center gap-2">
                <Tag className="w-4 h-4" />
                Ticket Type Breakdown
              </h3>
              <div className="space-y-3">
                {ticketTypeGroups.map((group: any, index: number) => (
                  <div
                    key={group.ticketType.id}
                    className="p-3 bg-gray-50 rounded-lg"
                  >
                    <div className="flex justify-between items-start mb-2">
                      <div>
                        <h4 className="font-medium">{group.ticketType.name}</h4>
                        {group.ticketType.description && (
                          <p className="text-sm text-muted-foreground">
                            {group.ticketType.description}
                          </p>
                        )}
                      </div>
                      <Badge variant="outline">
                        {group.quantity} ticket{group.quantity > 1 ? 's' : ''}
                      </Badge>
                    </div>
                    <div className="grid grid-cols-2 gap-4 text-sm">
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">
                          Unit Price:
                        </span>
                        <span>{formatCurrency(group.ticketType.price)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Subtotal:</span>
                        <span className="font-medium">
                          {formatCurrency(group.totalValue)}
                        </span>
                      </div>
                    </div>
                  </div>
                ))}

                <Separator />
                <div className="flex justify-between items-center text-sm font-semibold">
                  <span>Total for all ticket types:</span>
                  <span>{formatCurrency(order.totalAmount)}</span>
                </div>
              </div>
            </div>
          )}

          {/* Purchase Notes */}
          {order.purchaseNotes && (
            <div className="border rounded-lg p-4">
              <h3 className="font-semibold mb-3">Purchase Notes</h3>
              <p className="text-sm text-muted-foreground">
                {order.purchaseNotes}
              </p>
            </div>
          )}

          {/* Generated Tickets Information */}
          {order.tickets && order.tickets.length > 0 && (
            <div className="border rounded-lg p-4">
              <h3 className="font-semibold mb-3 flex items-center gap-2">
                <Ticket className="w-4 h-4" />
                Generated Tickets ({order.tickets.length})
              </h3>
              <div className="space-y-2 max-h-64 overflow-y-auto">
                {order.tickets.map((ticket: any, index: number) => (
                  <div
                    key={ticket.id}
                    className="flex items-center justify-between p-3 bg-gray-50 rounded border"
                  >
                    <div className="flex-1">
                      <div className="flex items-center gap-3">
                        <span className="font-mono text-sm font-medium">
                          {ticket.ticketId}
                        </span>
                        <Badge variant="outline" className="text-xs">
                          {ticket.ticketType?.name}
                        </Badge>
                      </div>
                      <div className="text-xs text-muted-foreground mt-1">
                        Price: {formatCurrency(ticket.ticketType?.price || 0)} •
                        Purchased:{' '}
                        {format(new Date(ticket.purchasedAt), 'MMM d, h:mm a')}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge
                        variant={
                          ticket.status === 'USED'
                            ? 'default'
                            : ticket.status === 'UNUSED'
                              ? 'secondary'
                              : 'destructive'
                        }
                        className="text-xs"
                      >
                        {ticket.status}
                      </Badge>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => copyToClipboard(ticket.ticketId)}
                      >
                        <Copy className="w-3 h-3" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* No Tickets Warning */}
          {(!order.tickets || order.tickets.length === 0) &&
            orderIsCompleted && (
              <div className="border rounded-lg p-4 bg-orange-50 border-orange-200">
                <div className="flex items-center gap-2 mb-2">
                  <AlertCircle className="w-4 h-4 text-orange-600" />
                  <h3 className="font-semibold text-orange-800">
                    No Tickets Generated
                  </h3>
                </div>
                <p className="text-sm text-orange-700">
                  This order is marked as completed but no tickets have been
                  generated. This might indicate an issue with the ticket
                  generation process.
                </p>
              </div>
            )}

          {/* Refund Section for Admins */}
          {canProcessRefund && order.refundStatus === 'INITIATED' && (
            <div className="border rounded-lg p-4 bg-orange-50">
              <h3 className="font-semibold mb-3 flex items-center gap-2 text-orange-800">
                <AlertCircle className="w-4 h-4" />
                Refund Request Pending
              </h3>
              <p className="text-sm text-orange-700 mb-4">
                This order has a pending refund request that requires admin
                approval.
              </p>

              <div className="space-y-3">
                <div>
                  <label className="text-sm font-medium">
                    Admin Notes (Optional)
                  </label>
                  <Textarea
                    placeholder="Add notes about the refund decision..."
                    value={refundNotes}
                    onChange={(e) => setRefundNotes(e.target.value)}
                    className="mt-1"
                  />
                </div>

                <div className="flex gap-2">
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button variant="default" disabled={isProcessing}>
                        <CheckCircle className="w-4 h-4 mr-1" />
                        Approve Refund
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>Approve Refund</AlertDialogTitle>
                        <AlertDialogDescription>
                          Are you sure you want to approve this refund of{' '}
                          {formatCurrency(order.totalAmount)}? This action
                          cannot be undone. The customer will be notified and
                          the refund will be processed with Paystack.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                          onClick={() => handleRefundAction(true)}
                        >
                          Approve Refund
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>

                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button variant="destructive" disabled={isProcessing}>
                        <XCircle className="w-4 h-4 mr-1" />
                        Reject Refund
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>Reject Refund</AlertDialogTitle>
                        <AlertDialogDescription>
                          Are you sure you want to reject this refund request?
                          The customer will be notified of the rejection.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                          onClick={() => handleRefundAction(false)}
                        >
                          Reject Refund
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </div>
              </div>
            </div>
          )}

          {/* Refund Initiation for Organizers */}
          {canInitiateRefund && (
            <div className="border rounded-lg p-4 bg-blue-50">
              <h3 className="font-semibold mb-3 flex items-center gap-2 text-blue-800">
                <AlertCircle className="w-4 h-4" />
                Initiate Refund
              </h3>
              <p className="text-sm text-blue-700 mb-4">
                You can initiate a refund request for this order. The request
                will be sent to administrators for approval.
              </p>

              <div className="space-y-3">
                <div>
                  <label className="text-sm font-medium">Refund Reason</label>
                  <Textarea
                    placeholder="Please provide a reason for the refund request..."
                    value={refundNotes}
                    onChange={(e) => setRefundNotes(e.target.value)}
                    className="mt-1"
                  />
                </div>

                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button
                      variant="outline"
                      disabled={isProcessing || !refundNotes.trim()}
                    >
                      <AlertCircle className="w-4 h-4 mr-1" />
                      Request Refund
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Request Refund</AlertDialogTitle>
                      <AlertDialogDescription>
                        Are you sure you want to request a refund for this order
                        of {formatCurrency(order.totalAmount)}? The request will
                        be sent to administrators for review and approval.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                      <AlertDialogAction
                        onClick={() => handleRefundAction(true)}
                      >
                        Submit Request
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </div>
            </div>
          )}

          {/* Additional Actions */}
          <div className="flex justify-between items-center pt-4 border-t">
            <div className="flex gap-2 flex-wrap">
              <Button
                variant="outline"
                onClick={() =>
                  window.open(`mailto:${customerInfo.email}`, '_blank')
                }
              >
                <Mail className="w-4 h-4 mr-1" />
                Email Customer
              </Button>

              {order.paystackId && (
                <Button
                  variant="outline"
                  onClick={() => copyToClipboard(order.paystackId)}
                >
                  <Copy className="w-4 h-4 mr-1" />
                  Copy Paystack ID
                </Button>
              )}

              {/* Download tickets (admins & organizers) - only if tickets exist */}
              {orderIsCompleted && order.tickets?.length > 0 && (
                <Button
                  variant="outline"
                  onClick={() => window.open(`/api/orders/${order.id}/tickets`)}
                >
                  <Download className="w-4 h-4 mr-1" />
                  Download Tickets (PDF)
                </Button>
              )}

              {/* Send tickets (admins only) - only if tickets exist */}
              {orderIsCompleted && isAdmin && order.tickets?.length > 0 && (
                <Button
                  onClick={async () => {
                    try {
                      setIsProcessing(true);
                      const { resendOrderTickets } = await import(
                        '@/actions/order.actions'
                      );
                      const res = await resendOrderTickets(order.id);
                      if (res.success) toast.success('Tickets email sent');
                      else
                        toast.error(
                          res.message || 'Failed to send tickets email'
                        );
                    } finally {
                      setIsProcessing(false);
                    }
                  }}
                  disabled={isProcessing}
                >
                  <Mail className="w-4 h-4 mr-1" />
                  Send Tickets by Email
                </Button>
              )}

              {/* Recover a PAID order whose tickets were not (fully) created: verifies the payment with
                  Paystack, creates the missing tickets, deducts stock and emails them. Admin only. */}
              {isAdmin &&
                order.paystackId &&
                order.paymentStatus !== 'REFUNDED' &&
                (order.tickets?.length ?? 0) < (order.quantity ?? 1) && (
                  <Button
                    variant="default"
                    onClick={async () => {
                      const missing =
                        (order.quantity ?? 0) - (order.tickets?.length ?? 0);
                      const ok = window.confirm(
                        `Issue the missing ${missing} ticket(s) for this order?\n\n` +
                          'The payment is re-checked with Paystack first. If it was not paid in full, nothing is created. ' +
                          'Stock is deducted and the tickets are emailed to the buyer.'
                      );
                      if (!ok) return;
                      try {
                        setIsProcessing(true);
                        const { recoverPaidOrder } = await import(
                          '@/actions/order.actions'
                        );
                        const res = await recoverPaidOrder(order.id);
                        if (res.success) {
                          toast.success(res.message || 'Order recovered');
                          onClose();
                          router.refresh();
                        } else {
                          toast.error(
                            res.message || 'Could not recover this order'
                          );
                        }
                      } catch {
                        toast.error('Could not recover this order');
                      } finally {
                        setIsProcessing(false);
                      }
                    }}
                    disabled={isProcessing}
                  >
                    <Ticket className="w-4 h-4 mr-1" />
                    {isProcessing ? 'Issuing tickets…' : 'Issue tickets (recover paid order)'}
                  </Button>
                )}
            </div>

            <Button variant="outline" onClick={onClose}>
              Close
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
