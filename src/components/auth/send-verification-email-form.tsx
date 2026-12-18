'use client';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { sendVerificationEmail } from '@/lib/auth-client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { MailIcon } from 'lucide-react';
import { safeRedirectPath } from '@/lib/safe-redirect';

export const SendVerificationEmailForm = ({ redirectTo }: { redirectTo?: string | null }) => {
  const [isPending, setIsPending] = useState(false);
  const router = useRouter();

  async function handleSubmit(evt: React.FormEvent<HTMLFormElement>) {
    evt.preventDefault();
    const formData = new FormData(evt.currentTarget);
    const email = String(formData.get('email'));

    if (!email) {
      return toast.error('Please enter your email.');
    }

    await sendVerificationEmail({
      email,
      callbackURL: safeRedirectPath(redirectTo) ?? '/auth/verify',
      fetchOptions: {
        onRequest: () => {
          setIsPending(true);
        },
        onResponse: () => {
          setIsPending(false);
        },
        onError: (ctx) => {
          toast.error(ctx.error.message);
        },
        onSuccess: () => {
          toast.success('Verification email sent successfully.');
          router.push('/auth/verify/success');
        },
      },
    });
  }

  return (
    <form className="space-y-4 mx-auto max-w-sm" onSubmit={handleSubmit}>
      <div className="space-y-2">
        <Label htmlFor="email" className="text-gray-300">
          Your Email Address
        </Label>
        <div className="relative">
          <MailIcon className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-500 h-4 w-4" />
          <Input
            type="email"
            id="email"
            name="email"
            placeholder="you@example.com"
            className="pl-10 bg-gray-800 border-gray-700 text-white placeholder:text-gray-500 focus:ring-purple-500 focus:border-purple-500"
            required
          />
        </div>
      </div>

      <Button
        type="submit"
        className="w-full bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-700 hover:to-indigo-700 text-white"
        disabled={isPending}
      >
        {isPending ? 'Sending...' : 'Resend Verification Email'}
      </Button>

      <p className="text-xs text-gray-500 text-center">
        We&apos;ll send a new verification link to the email address associated
        with your account.
      </p>
    </form>
  );
};
