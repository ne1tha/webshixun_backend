"use client";

import { cva, type VariantProps } from "class-variance-authority";
import { motion, useReducedMotion } from "framer-motion";
import { forwardRef, type ComponentPropsWithoutRef } from "react";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-brand-700)] disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        default:
          "bg-[var(--color-brand-700)] text-white hover:bg-[var(--color-brand-800)]",
        outline:
          "border border-[var(--color-brand-700)] text-[var(--color-brand-700)] hover:bg-[var(--color-brand-50)]",
        ghost:
          "text-[var(--color-brand-700)] hover:bg-[var(--color-brand-50)]",
        destructive:
          "bg-red-600 text-white hover:bg-red-700",
      },
      size: {
        sm: "h-8 px-3 text-sm rounded-[var(--radius)]",
        md: "h-10 px-4 text-sm rounded-[var(--radius)]",
        lg: "h-12 px-6 text-base rounded-[var(--radius)]",
      },
    },
    defaultVariants: { variant: "default", size: "md" },
  }
);

type ButtonProps = ComponentPropsWithoutRef<"button"> &
  VariantProps<typeof buttonVariants>;

const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, onClick, ...props }, ref) => {
    const prefersReduced = useReducedMotion();

    return (
      <motion.div
        style={{ display: "contents" }}
        {...(!prefersReduced && { whileTap: { scale: 0.97 } })}
        transition={{ type: "spring", stiffness: 400, damping: 20 }}
      >
        <button
          ref={ref}
          className={cn(buttonVariants({ variant, size }), className)}
          onClick={onClick}
          {...props}
        />
      </motion.div>
    );
  }
);
Button.displayName = "Button";

export { Button, buttonVariants };
