import React from "react";
import { cn } from "@/lib/utils";
import type { UpiAppId } from "@/lib/upi-parser";

interface UpiLogoProps {
  appId?: UpiAppId | string;
  size?: number;
  className?: string;
}

export default function UpiLogo({ appId, size = 28, className }: UpiLogoProps) {
  const s = size;

  switch (appId) {
    case "google_pay":
      return (
        <svg
          width={s}
          height={s}
          viewBox="0 0 32 32"
          fill="none"
          aria-label="Google Pay logo"
          className={cn("shrink-0 rounded-lg", className)}
        >
          <rect width="32" height="32" rx="8" fill="#FFFFFF" stroke="#E2E8F0" strokeWidth="1" />
          <path d="M23.2 16.3c0-.5-.04-1-.13-1.45H16v2.75h4.05a3.46 3.46 0 0 1-1.5 2.27v1.88h2.42c1.42-1.3 2.23-3.23 2.23-5.45Z" fill="#4285F4" />
          <path d="M16 23.6c2.02 0 3.72-.67 4.96-1.82l-2.42-1.88c-.67.45-1.53.72-2.54.72-1.95 0-3.61-1.32-4.2-3.1H9.3v1.94A7.5 7.5 0 0 0 16 23.6Z" fill="#34A853" />
          <path d="M11.8 17.52a4.5 4.5 0 0 1 0-2.88V12.7H9.3a7.5 7.5 0 0 0 0 6.76l2.5-1.94Z" fill="#FBBC05" />
          <path d="M16 11.54c1.1 0 2.09.38 2.86 1.12l2.15-2.15A7.46 7.46 0 0 0 16 8.56a7.5 7.5 0 0 0-6.7 4.14l2.5 1.94c.59-1.78 2.25-3.1 4.2-3.1Z" fill="#EA4335" />
        </svg>
      );

    case "phonepe":
      return (
        <svg
          width={s}
          height={s}
          viewBox="0 0 32 32"
          fill="none"
          aria-label="PhonePe logo"
          className={cn("shrink-0 rounded-lg", className)}
        >
          <rect width="32" height="32" rx="8" fill="#5F259F" />
          <text
            x="16"
            y="21.5"
            textAnchor="middle"
            fontSize="16"
            fontWeight="800"
            fill="#FFFFFF"
            fontFamily="sans-serif"
          >
            पे
          </text>
        </svg>
      );

    case "paytm":
      return (
        <svg
          width={s}
          height={s}
          viewBox="0 0 32 32"
          fill="none"
          aria-label="Paytm logo"
          className={cn("shrink-0 rounded-lg", className)}
        >
          <rect width="32" height="32" rx="8" fill="#E0F4FC" />
          <text
            x="16"
            y="19"
            textAnchor="middle"
            fontSize="8.5"
            fontWeight="800"
            letterSpacing="-0.3"
            fontFamily="sans-serif"
          >
            <tspan fill="#002970">Pay</tspan>
            <tspan fill="#00BAF2">tm</tspan>
          </text>
        </svg>
      );

    case "bhim":
      return (
        <svg
          width={s}
          height={s}
          viewBox="0 0 32 32"
          fill="none"
          aria-label="BHIM logo"
          className={cn("shrink-0 rounded-lg", className)}
        >
          <rect width="32" height="32" rx="8" fill="#FFFFFF" stroke="#E2E8F0" strokeWidth="1" />
          <path d="M10.5 7.5 19.5 16l-9 8.5 2.4-8.5-2.4-8.5Z" fill="#0F8A43" />
          <path d="M15.2 7.5 24.2 16l-9 8.5 2.4-8.5-2.4-8.5Z" fill="#F26722" opacity="0.92" />
        </svg>
      );

    case "cred":
      return (
        <svg
          width={s}
          height={s}
          viewBox="0 0 32 32"
          fill="none"
          aria-label="CRED logo"
          className={cn("shrink-0 rounded-lg", className)}
        >
          <rect width="32" height="32" rx="8" fill="#0F172A" />
          <path d="M9 8h14v9.5c0 4-3.3 6.7-7 8-3.7-1.3-7-4-7-8V8Z" stroke="#FFFFFF" strokeWidth="2" />
          <path d="M19.2 13.8a3.6 3.6 0 1 0 0 4.4" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );

    case "amazon_pay":
      return (
        <svg
          width={s}
          height={s}
          viewBox="0 0 32 32"
          fill="none"
          aria-label="Amazon Pay logo"
          className={cn("shrink-0 rounded-lg", className)}
        >
          <rect width="32" height="32" rx="8" fill="#131921" />
          <text
            x="16"
            y="18"
            textAnchor="middle"
            fontSize="14"
            fontWeight="800"
            fill="#FFFFFF"
            fontFamily="sans-serif"
          >
            a
          </text>
          <path d="M8.5 21.5c4.5 3 10.5 3 15 0" stroke="#FF9900" strokeWidth="2" strokeLinecap="round" />
          <path d="M21.5 20.4l2.2 1.1-1.3 2.1" stroke="#FF9900" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );

    case "navi":
      return (
        <svg
          width={s}
          height={s}
          viewBox="0 0 32 32"
          fill="none"
          aria-label="Navi logo"
          className={cn("shrink-0 rounded-lg", className)}
        >
          <rect width="32" height="32" rx="8" fill="#00B386" />
          <path d="M10 22V10l12 12V10" stroke="#FFFFFF" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );

    case "super_money":
      return (
        <svg
          width={s}
          height={s}
          viewBox="0 0 32 32"
          fill="none"
          aria-label="Super.money logo"
          className={cn("shrink-0 rounded-lg", className)}
        >
          <rect width="32" height="32" rx="8" fill="#0B1220" />
          <text
            x="16"
            y="20"
            textAnchor="middle"
            fontSize="12"
            fontWeight="800"
            fill="#84CC16"
            fontFamily="sans-serif"
          >
            S.
          </text>
        </svg>
      );

    case "mobikwik":
      return (
        <svg
          width={s}
          height={s}
          viewBox="0 0 32 32"
          fill="none"
          aria-label="MobiKwik logo"
          className={cn("shrink-0 rounded-lg", className)}
        >
          <rect width="32" height="32" rx="8" fill="#0069D9" />
          <path d="M8.5 22V10l7.5 7 7.5-7v12" stroke="#FFFFFF" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );

    case "jupiter":
      return (
        <svg
          width={s}
          height={s}
          viewBox="0 0 32 32"
          fill="none"
          aria-label="Jupiter logo"
          className={cn("shrink-0 rounded-lg", className)}
        >
          <rect width="32" height="32" rx="8" fill="#F97316" />
          <circle cx="16" cy="16" r="5.5" fill="#FFFFFF" />
          <ellipse cx="16" cy="16" rx="10.5" ry="3.8" transform="rotate(-20 16 16)" stroke="#FFEDD5" strokeWidth="1.8" />
        </svg>
      );

    case "fi_money":
      return (
        <svg
          width={s}
          height={s}
          viewBox="0 0 32 32"
          fill="none"
          aria-label="Fi Money logo"
          className={cn("shrink-0 rounded-lg", className)}
        >
          <rect width="32" height="32" rx="8" fill="#00A896" />
          <text
            x="16"
            y="21"
            textAnchor="middle"
            fontSize="14"
            fontWeight="800"
            fill="#FFFFFF"
            fontFamily="sans-serif"
          >
            Fi
          </text>
        </svg>
      );

    case "slice":
      return (
        <svg
          width={s}
          height={s}
          viewBox="0 0 32 32"
          fill="none"
          aria-label="Slice logo"
          className={cn("shrink-0 rounded-lg", className)}
        >
          <rect width="32" height="32" rx="8" fill="#EA580C" />
          <path d="M16 7a9 9 0 1 1-9 9h9V7Z" fill="#FFFFFF" />
        </svg>
      );

    case "fampay":
      return (
        <svg
          width={s}
          height={s}
          viewBox="0 0 32 32"
          fill="none"
          aria-label="FamApp logo"
          className={cn("shrink-0 rounded-lg", className)}
        >
          <rect width="32" height="32" rx="8" fill="#18181B" />
          <path d="M17.5 6.5 9.5 18h5.5l-1.5 7.5 9-11.5h-5.5l.5-7.5Z" fill="#FBBF24" />
        </svg>
      );

    case "bank_email":
      return (
        <svg
          width={s}
          height={s}
          viewBox="0 0 32 32"
          fill="none"
          aria-label="Bank Email logo"
          className={cn("shrink-0 rounded-lg", className)}
        >
          <rect width="32" height="32" rx="8" fill="#0F766E" />
          <rect x="6" y="9" width="20" height="14" rx="2.5" stroke="#FFFFFF" strokeWidth="2" />
          <path d="M6.8 10.5 16 17.2l9.2-6.7" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="24" cy="22.5" r="4.5" fill="#10B981" stroke="#FFFFFF" strokeWidth="1.2" />
          <path d="M22.2 22.5l1.2 1.2 2.4-2.4" stroke="#FFFFFF" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );

    case "bank_app":
      return (
        <svg
          width={s}
          height={s}
          viewBox="0 0 32 32"
          fill="none"
          aria-label="Bank App logo"
          className={cn("shrink-0 rounded-lg", className)}
        >
          <rect width="32" height="32" rx="8" fill="#1E3A8A" />
          <path d="M7 12.5 16 7l9 5.5H7Z" fill="#FFFFFF" />
          <rect x="9" y="14.5" width="2.4" height="7" rx="0.6" fill="#FFFFFF" />
          <rect x="14.8" y="14.5" width="2.4" height="7" rx="0.6" fill="#FFFFFF" />
          <rect x="20.6" y="14.5" width="2.4" height="7" rx="0.6" fill="#FFFFFF" />
          <rect x="7" y="22.5" width="18" height="2.4" rx="0.8" fill="#93C5FD" />
        </svg>
      );

    case "bank_sms_alert":
      return (
        <svg
          width={s}
          height={s}
          viewBox="0 0 32 32"
          fill="none"
          aria-label="Bank SMS logo"
          className={cn("shrink-0 rounded-lg", className)}
        >
          <rect width="32" height="32" rx="8" fill="#4338CA" />
          <path
            d="M7 10.5A2.5 2.5 0 0 1 9.5 8h13A2.5 2.5 0 0 1 25 10.5v8A2.5 2.5 0 0 1 22.5 21H14l-4.5 3.5V21H9.5A2.5 2.5 0 0 1 7 18.5v-8Z"
            stroke="#FFFFFF"
            strokeWidth="1.9"
            strokeLinejoin="round"
          />
          <path
            d="M11 13h10M11 16.5h6.5"
            stroke="#C7D2FE"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
          <circle cx="24" cy="22.5" r="4.5" fill="#10B981" stroke="#FFFFFF" strokeWidth="1.2" />
          <path
            d="M22.2 22.5l1.2 1.2 2.4-2.4"
            stroke="#FFFFFF"
            strokeWidth="1.3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    default:
      return (
        <svg
          width={s}
          height={s}
          viewBox="0 0 32 32"
          fill="none"
          aria-label="UPI logo"
          className={cn("shrink-0 rounded-lg", className)}
        >
          <rect width="32" height="32" rx="8" fill="#ECFDF5" />
          <path d="M10.5 8 19 16l-8.5 8 2-8-2-8Z" fill="#059669" />
          <path d="M15.5 8 24 16l-8.5 8 2-8-2-8Z" fill="#F97316" />
        </svg>
      );
  }
}
