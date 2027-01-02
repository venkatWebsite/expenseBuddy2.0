
import React from "react";
import { cn } from "@/lib/utils";

interface MobileContainerProps {
  children: React.ReactNode;
  className?: string;
  withPadding?: boolean;
}

export default function MobileContainer({ 
  children, 
  className,
  withPadding = true 
}: MobileContainerProps) {
  return (
    <div className="min-h-screen w-full bg-background flex justify-center">
      <div className={cn(
        "w-full max-w-md bg-background min-h-screen relative overflow-x-hidden",
        withPadding && "px-4 pt-[calc(0.75rem+env(safe-area-inset-top))] pb-[calc(8.5rem+env(safe-area-inset-bottom))]",
        className
      )}>
        {children}
      </div>
    </div>
  );
}
