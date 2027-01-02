import React from "react";
import { Link, useLocation } from "wouter";
import { Home, Plus, PieChart } from "lucide-react";
import { cn } from "@/lib/utils";

export default function BottomNav() {
  const [location] = useLocation();

  const navItems = [
    { href: "/", icon: Home, label: "Home" },
    { href: "/add", icon: Plus, label: "Add", isFab: true },
    { href: "/stats", icon: PieChart, label: "Stats" },
  ];

  return (
    <div className="mobile-bottom-nav fixed bottom-0 left-0 right-0 z-50 flex items-center justify-center px-4 pt-2 pb-[max(1rem,env(safe-area-inset-bottom))] pointer-events-none">
      <nav
        aria-label="Main navigation"
        className="pointer-events-auto flex items-center justify-around w-full max-w-md px-6 py-3 bg-card/90 backdrop-blur-xl border border-border/80 shadow-xl shadow-black/10 dark:shadow-black/40 rounded-2xl"
      >
        {navItems.map((item) => {
          const isActive = item.isFab
            ? location.startsWith("/add")
            : location === item.href;

          if (item.isFab) {
            return (
              <Link key={item.href} href={item.href} aria-label="Add transaction">
                <div
                  className={cn(
                    "flex items-center justify-center w-13 h-13 -mt-8 rounded-2xl shadow-lg transition-all active:scale-95 cursor-pointer",
                    "bg-primary text-primary-foreground shadow-primary/25 hover:brightness-105",
                    isActive && "ring-4 ring-primary/20",
                  )}
                  data-testid="nav-fab-add"
                >
                  <Plus className="w-6 h-6" strokeWidth={2.5} />
                </div>
              </Link>
            );
          }

          return (
            <Link key={item.href} href={item.href} aria-label={item.label}>
              <div
                className={cn(
                  "flex flex-col items-center justify-center gap-1 cursor-pointer transition-colors duration-200 px-3 py-0.5 rounded-xl",
                  isActive ? "text-primary" : "text-muted-foreground hover:text-foreground",
                )}
                data-testid={`nav-item-${item.label.toLowerCase()}`}
              >
                <item.icon
                  className="w-5 h-5 transition-all duration-200"
                  strokeWidth={isActive ? 2.5 : 1.9}
                />
                <span className={cn("text-[10px]", isActive ? "font-bold" : "font-medium")}>
                  {item.label}
                </span>
              </div>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
