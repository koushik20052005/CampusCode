"use client";

import React from "react";

/* MagneticButton neutralised: it used to translate the button toward the
   cursor (spring, up to 100px) which made buttons visibly float/lift on
   hover and click. Buttons must stay completely still, so this is now a
   plain passthrough wrapper — same props, no mouse tracking, no motion. */
export const MagneticButton = ({
  children,
  className = "",
}: {
  children: React.ReactNode;
  strength?: number;
  maxDistance?: number;
  className?: string;
}) => {
  return <div className={`inline-flex ${className}`}>{children}</div>;
};
