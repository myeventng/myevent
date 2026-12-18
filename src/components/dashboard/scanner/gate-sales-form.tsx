'use client';

import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { saveGateSales } from '@/actions/scanner-settings.actions';

export function GateSalesForm({ eventId, initialEnabled, canEdit }: { eventId: string; initialEnabled: boolean; canEdit: boolean }) {
  const [enabled, setEnabled] = useState(initialEnabled);
  const [saved, setSaved] = useState(initialEnabled);
  const [pending, start] = useTransition();
  return (
    <Card>
      <CardHeader>
        <CardTitle>Buy tickets at the gate</CardTitle>
        <CardDescription>
          Online ticket sales always close when the event starts. Turn this on to show visitors a
          &ldquo;tickets are available at the gate&rdquo; notice on the event page from that moment until the event ends.
          It is off by default, in which case the page simply says online sales have closed.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-center gap-3">
          <Switch id="gate-sales" checked={enabled} onCheckedChange={setEnabled} disabled={!canEdit || pending} />
          <Label htmlFor="gate-sales" className="cursor-pointer">Show &ldquo;buy at the gate&rdquo; once the event has started</Label>
        </div>
        <p className="text-xs text-muted-foreground">
          This only changes what the page says. To actually sell at the door, generate physical tickets for your team
          to hand out &mdash; they can be generated until the event ends.
        </p>
        {canEdit ? (
          <Button disabled={pending || enabled === saved} onClick={() => start(async () => {
            const r = await saveGateSales({ eventId, enabled });
            if (r.success) { setSaved(enabled); toast.success(r.message ?? 'Saved'); } else toast.error(r.message);
          })}>{pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Save</Button>
        ) : <p className="text-sm text-muted-foreground">Only the event owner can change this.</p>}
      </CardContent>
    </Card>
  );
}
