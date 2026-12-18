'use client';

import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { DatePicker } from '@/components/layout/date-picker';
import { Input } from '@/components/ui/input';
import { addHours, startOfDay, addDays } from 'date-fns';
import {
  applyTimeString,
  isValidDate,
  safeFormat,
  toValidDate,
} from '@/lib/date-utils';

// Form schema for this step
const formSchema = z
  .object({
    startDateTime: z.date({
      required_error: 'Start date and time is required',
      invalid_type_error: 'Enter a valid start date and time',
    }),
    endDateTime: z.date({
      required_error: 'End date and time is required',
      invalid_type_error: 'Enter a valid end date and time',
    }),
    lateEntry: z.date().optional(),
  })
  .refine(
    (data) => {
      return data.endDateTime > data.startDateTime;
    },
    {
      message: 'End date must be after start date',
      path: ['endDateTime'],
    }
  )
  .refine(
    (data) => {
      return !data.lateEntry || data.lateEntry >= data.startDateTime;
    },
    {
      message: 'Late entry time must be after or same as start time',
      path: ['lateEntry'],
    }
  )
  .refine(
    (data) => {
      return !data.lateEntry || data.lateEntry <= data.endDateTime;
    },
    {
      message: 'Late entry time must be before or same as end time',
      path: ['lateEntry'],
    }
  );

type FormValues = z.infer<typeof formSchema>;

interface EventScheduleProps {
  formData: any;
  /** Team member editing after the event started: start and end cannot change. */
  lockSchedule?: boolean;
  updateFormData: (data: Partial<FormValues>) => void;
  onNext: () => void;
  onPrevious: () => void;
}

export function EventSchedule({
  formData,
  lockSchedule = false,
  updateFormData,
  onNext,
  onPrevious,
}: EventScheduleProps) {
  const today = new Date();
  const tomorrow = addDays(today, 1);
  const defaultStart = startOfDay(addHours(tomorrow, 18));
  const defaultEnd = addHours(defaultStart, 3);

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      startDateTime: toValidDate(formData.startDateTime) || defaultStart,
      endDateTime: toValidDate(formData.endDateTime) || defaultEnd,
      lateEntry: toValidDate(formData.lateEntry),
    },
  });

  // Handle form submission
  const onSubmit = (values: FormValues) => {
    updateFormData(values);
    onNext();
  };

  // Handle date and time changes with proper form integration
  const handleStartDateChange = (date: Date | undefined) => {
    if (date) {
      const currentStart = toValidDate(form.getValues('startDateTime'));
      const newStart = new Date(date);
      // Preserve the time from current start
      if (currentStart) {
        newStart.setHours(currentStart.getHours(), currentStart.getMinutes());
      }
      form.setValue('startDateTime', newStart, { shouldValidate: true });

      // If end date is before the new start date, update it
      const endDate = toValidDate(form.getValues('endDateTime'));
      if (!endDate || endDate < newStart) {
        const newEnd = addHours(newStart, 3);
        form.setValue('endDateTime', newEnd, { shouldValidate: true });
      }
    }
  };

  const handleEndDateChange = (date: Date | undefined) => {
    if (date) {
      const currentEnd = toValidDate(form.getValues('endDateTime'));
      const newEnd = new Date(date);
      // Preserve the time from current end
      if (currentEnd) {
        newEnd.setHours(currentEnd.getHours(), currentEnd.getMinutes());
      }
      form.setValue('endDateTime', newEnd, { shouldValidate: true });
    }
  };

  const handleLateEntryDateChange = (date: Date | undefined) => {
    if (date) {
      const currentLateEntry = toValidDate(form.getValues('lateEntry'));
      const newLateEntry = new Date(date);
      if (currentLateEntry) {
        // Preserve the time from current late entry
        newLateEntry.setHours(
          currentLateEntry.getHours(),
          currentLateEntry.getMinutes()
        );
      } else {
        // Use start time as default
        const startTime = toValidDate(form.getValues('startDateTime'));
        if (startTime) {
          newLateEntry.setHours(startTime.getHours(), startTime.getMinutes());
        }
      }
      form.setValue('lateEntry', newLateEntry, { shouldValidate: true });
    } else {
      form.setValue('lateEntry', undefined, { shouldValidate: true });
    }
  };

  //Calculate duration correctly
  const calculateDuration = (startDate: Date, endDate: Date) => {
    if (!isValidDate(startDate) || !isValidDate(endDate)) return '—';
    const diffInMs = endDate.getTime() - startDate.getTime();
    const diffInHours = diffInMs / (1000 * 60 * 60);

    if (diffInHours < 1) {
      const minutes = Math.round(diffInHours * 60);
      return `${minutes} minute${minutes !== 1 ? 's' : ''}`;
    } else if (diffInHours < 24) {
      const hours = Math.floor(diffInHours);
      const minutes = Math.round((diffInHours - hours) * 60);

      if (minutes === 0) {
        return `${hours} hour${hours !== 1 ? 's' : ''}`;
      } else {
        return `${hours} hour${hours !== 1 ? 's' : ''} ${minutes} minute${minutes !== 1 ? 's' : ''}`;
      }
    } else {
      const days = Math.floor(diffInHours / 24);
      const remainingHours = Math.floor(diffInHours % 24);

      if (remainingHours === 0) {
        return `${days} day${days !== 1 ? 's' : ''}`;
      } else {
        return `${days} day${days !== 1 ? 's' : ''} ${remainingHours} hour${remainingHours !== 1 ? 's' : ''}`;
      }
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold">Event Schedule</h2>
        <p className="text-muted-foreground">
          Set the date and time for your event.
        </p>
      </div>

      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
          {lockSchedule && (
            <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800">
              This event has started, so its date and time are locked. Only the event owner can change them.
            </p>
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Start Date and Time */}
            <div className="space-y-4">
              <FormField
                control={form.control}
                name="startDateTime"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Start Date</FormLabel>
                    <DatePicker
                      date={field.value}
                      onSelect={handleStartDateChange}
                      disabled={lockSchedule}
                    />
                    <FormDescription>
                      The date when your event starts.
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="startDateTime"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Start Time</FormLabel>
                    <FormControl>
                      <Input
                        type="time"
                        disabled={lockSchedule}
                        value={safeFormat(field.value, 'HH:mm')}
                        onChange={(e) => {
                          // Empty/partial value while typing -> ignore, keep last valid date
                          const newStart = applyTimeString(
                            field.value,
                            e.target.value
                          );
                          if (!newStart) return;
                          field.onChange(newStart);

                          // If end date is before the new start date, update it
                          const endDate = toValidDate(
                            form.getValues('endDateTime')
                          );
                          if (!endDate || endDate < newStart) {
                            const newEnd = addHours(newStart, 3);
                            form.setValue('endDateTime', newEnd, {
                              shouldValidate: true,
                            });
                          }
                        }}
                      />
                    </FormControl>
                    <FormDescription>
                      The time when your event starts.
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            {/* End Date and Time */}
            <div className="space-y-4">
              <FormField
                control={form.control}
                name="endDateTime"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>End Date</FormLabel>
                    <DatePicker
                      date={field.value}
                      onSelect={handleEndDateChange}
                      disabled={lockSchedule}
                    />
                    <FormDescription>
                      The date when your event ends.
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="endDateTime"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>End Time</FormLabel>
                    <FormControl>
                      <Input
                        type="time"
                        disabled={lockSchedule}
                        value={safeFormat(field.value, 'HH:mm')}
                        onChange={(e) => {
                          const newEnd = applyTimeString(
                            field.value,
                            e.target.value
                          );
                          if (!newEnd) return;
                          field.onChange(newEnd);
                        }}
                      />
                    </FormControl>
                    <FormDescription>
                      The time when your event ends.
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
          </div>

          {/* Late Entry (Optional) */}
          <div className="space-y-4">
            <FormField
              control={form.control}
              name="lateEntry"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Late Entry Date (Optional)</FormLabel>
                  <DatePicker
                    date={field.value}
                    onSelect={handleLateEntryDateChange}
                    placeholder="Select latest entry date"
                  />
                  <FormDescription>
                    The latest date attendees can enter the event. Leave empty
                    if there&apos;s no late entry restriction.
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />

            {form.watch('lateEntry') && (
              <FormField
                control={form.control}
                name="lateEntry"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Late Entry Time</FormLabel>
                    <FormControl>
                      <Input
                        type="time"
                        value={safeFormat(field.value, 'HH:mm')}
                        onChange={(e) => {
                          const newLateEntry = applyTimeString(
                            field.value,
                            e.target.value
                          );
                          if (newLateEntry) field.onChange(newLateEntry);
                        }}
                      />
                    </FormControl>
                    <FormDescription>
                      The latest time attendees can enter the event.
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
            )}
          </div>

          <div className="p-4 bg-muted/50 rounded-lg">
            <h3 className="font-medium mb-2">Event Summary</h3>
            <div className="space-y-1 text-sm">
              <p>
                <strong>Start:</strong>{' '}
                {safeFormat(form.watch('startDateTime'), 'PPP p', '—')}
              </p>
              <p>
                <strong>End:</strong>{' '}
                {safeFormat(form.watch('endDateTime'), 'PPP p', '—')}
              </p>
              {form.watch('lateEntry') && (
                <p>
                  <strong>Late Entry Until:</strong>{' '}
                  {safeFormat(form.watch('lateEntry'), 'PPP p', '—')}
                </p>
              )}
              <p>
                <strong>Duration:</strong>{' '}
                {calculateDuration(
                  form.watch('startDateTime'),
                  form.watch('endDateTime')
                )}
              </p>
            </div>
          </div>

          <div className="flex justify-between">
            <Button type="button" variant="outline" onClick={onPrevious}>
              Previous
            </Button>
            <Button type="submit">Next</Button>
          </div>
        </form>
      </Form>
    </div>
  );
}
