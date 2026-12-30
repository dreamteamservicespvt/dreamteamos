/**
 * The streak's fire (2026-12-30): real orange fire, a small one before the first day, bigger from day 1, 7 and 30.
 * Rendered once into small moving pictures, so no 3D code runs on a phone. It stands still for people who asked their
 * device for less motion, and wherever `still` is given (long lists).
 */
import big from "@/assets/streak/big.webp";
import bigStill from "@/assets/streak/big-still.webp";
import ember from "@/assets/streak/ember.webp";
import emberStill from "@/assets/streak/ember-still.webp";
import huge from "@/assets/streak/huge.webp";
import hugeStill from "@/assets/streak/huge-still.webp";
import lit from "@/assets/streak/lit.webp";
import litStill from "@/assets/streak/lit-still.webp";
import { cn } from "@/lib/utils";
import { fireOf } from "@/utils/dailyStreak";

const ART = { ember: [ember, emberStill], lit: [lit, litStill], big: [big, bigStill], huge: [huge, hugeStill] } as const;

export default function StreakFire({ streak, size, still = false, className }: { streak: number; size: number; still?: boolean; className?: string }) {
  const [moving, quiet] = ART[fireOf(streak)];
  return (
    <picture className={cn("block shrink-0", className)} style={{ width: Math.round(size * 0.8), height: size }}>
      {!still && <source media="(prefers-reduced-motion: reduce)" srcSet={quiet} />}
      {/* The film is square; its empty sides are cut off. */}
      <img src={still ? quiet : moving} width={size} height={size} alt="" draggable={false} data-fire={fireOf(streak)} className="h-full w-full max-w-none object-cover" />
    </picture>
  );
}
