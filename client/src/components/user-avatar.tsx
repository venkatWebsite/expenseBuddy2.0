import React, { useState, useEffect } from "react";
import { cn } from "@/lib/utils";

interface UserAvatarProps {
  name?: string;
  avatarDataUrl?: string;
  size?: "sm" | "lg";
  className?: string;
}

export default function UserAvatar({
  name,
  avatarDataUrl,
  size = "sm",
  className,
}: UserAvatarProps) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [avatarDataUrl]);

  const initial = (name?.trim() || "U").charAt(0).toUpperCase();
  const showImage = Boolean(avatarDataUrl && !imgFailed);

  return (
    <div
      className={cn(
        "flex items-center justify-center overflow-hidden border border-primary/20 bg-primary/12 shrink-0",
        size === "lg" ? "w-24 h-24 rounded-3xl" : "w-11 h-11 rounded-2xl",
        className,
      )}
    >
      {showImage ? (
        <img
          src={avatarDataUrl}
          alt={name ? `${name}'s avatar` : "User avatar"}
          onError={() => setImgFailed(true)}
          className="w-full h-full object-cover"
        />
      ) : (
        <span
          className={cn(
            "font-bold text-primary select-none",
            size === "lg" ? "text-3xl" : "text-base",
          )}
        >
          {initial}
        </span>
      )}
    </div>
  );
}
