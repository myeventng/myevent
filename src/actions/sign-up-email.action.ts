"use server";

import { auth, ErrorCode } from "@/lib/auth";
import { APIError } from "better-auth/api";
import { safeRedirectPath } from "@/lib/safe-redirect";

export async function signUpEmailAction(formData: FormData) {
  const name = String(formData.get("name"));
  if (!name) return { error: "Please enter your name" };

  // Any valid email address is accepted. Ownership is proven by the
  // verification link sent after sign-up (requireEmailVerification).
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  if (!email) return { error: "Please enter your email" };

  const password = String(formData.get("password"));
  if (!password) return { error: "Please enter your password" };

  // Where the verification link should land afterwards (e.g. back into a staff invitation).
  const callbackURL = safeRedirectPath(String(formData.get("redirectTo") ?? "")) ?? undefined;

  try {
    await auth.api.signUpEmail({
      body: {
        name,
        email,
        password,
        ...(callbackURL ? { callbackURL } : {}),
      },
    });

    return { error: null, email };
  } catch (err) {
    if (err instanceof APIError) {
      const errCode = err.body ? (err.body.code as ErrorCode) : "UNKNOWN";

      switch (errCode) {
        case "USER_ALREADY_EXISTS":
          return { error: "Oops! Something went wrong. Please try again." };
        default:
          return { error: err.message };
      }
    }

    return { error: "Internal Server Error" };
  }
}
