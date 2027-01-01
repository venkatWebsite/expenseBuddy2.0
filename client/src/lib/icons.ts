import {
  Utensils,
  Car,
  ShoppingBag,
  Zap,
  Film,
  HeartPulse,
  Tag,
  Receipt,
  Gamepad2,
  Home,
  BookOpen,
  Wallet,
  Dumbbell,
  Gift,
  Coffee,
  Music,
  Dog,
  ArrowLeftRight,
  Users,
  Smartphone,
  type LucideIcon,
} from "lucide-react";

const ICON_MAP: Record<string, LucideIcon> = {
  Utensils,
  Car,
  ShoppingBag,
  Zap,
  Film,
  HeartPulse,
  Tag,
  Receipt,
  Gamepad2,
  Home,
  BookOpen,
  Wallet,
  Dumbbell,
  Gift,
  Coffee,
  Music,
  Dog,
  ArrowLeftRight,
  Users,
  Smartphone,
};

export function getIconComponent(name?: string): LucideIcon {
  if (!name) return Tag;
  return ICON_MAP[name] || Tag;
}

export function detectCategoryIcon(categoryName: string): string {
  const lowerName = categoryName.toLowerCase();
  if (/(food|eat|restaurant|dinner|lunch|breakfast|meal)/.test(lowerName)) return "Utensils";
  if (/(car|travel|fuel|petrol|diesel|bike|taxi|uber|ola|cab|bus|train|flight)/.test(lowerName)) return "Car";
  if (/(shop|grocery|groceries|buy|cloth|apparel|mall|amazon)/.test(lowerName)) return "ShoppingBag";
  if (/(bill|pay|rent|electricity|water|gas|wifi|internet|phone|mobile|recharge)/.test(lowerName)) return "Receipt";
  if (/(health|med|doctor|hospital|pharmacy|clinic)/.test(lowerName)) return "HeartPulse";
  if (/(game|play|entertainment|movie|fun|netflix|prime|hotstar|spotify)/.test(lowerName)) return "Gamepad2";
  if (/(home|house|flat|room|furniture|decor)/.test(lowerName)) return "Home";
  if (/(study|book|education|school|college|course|tutor|tuition)/.test(lowerName)) return "BookOpen";
  if (/(salary|paycheck|income|bonus|freelance|dividend)/.test(lowerName)) return "Wallet";
  if (/(gym|fit|sport|yoga|workout)/.test(lowerName)) return "Dumbbell";
  if (/(gift|present|donation|charity)/.test(lowerName)) return "Gift";
  if (/(coffee|tea|drink|starbucks|cafe)/.test(lowerName)) return "Coffee";
  if (/(party|club|event|concert|music)/.test(lowerName)) return "Music";
  if (/(pet|dog|cat|vet)/.test(lowerName)) return "Dog";
  if (/(transfer|p2p|upi|send|split|lend|borrow)/.test(lowerName)) return "ArrowLeftRight";
  if (/(friend|peer|family|person|contact)/.test(lowerName)) return "Users";
  return "Tag";
}
