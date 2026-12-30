"use client";

import type { ReactNode } from "react";
import { type DragControls, Reorder, useDragControls } from "motion/react";

/**
 * One reorderable section. The card itself follows the pointer while dragging
 * (Motion `Reorder.Item`, so the held section glides and the rest spring out of
 * the way); `dragListener` is off so a drag only begins from the ⠿ handle — the
 * title input and buttons inside stay clickable. The handle gets `controls` via
 * the render-prop child and calls `controls.start(e)` on pointer-down.
 */
export default function SectionCard({
  value,
  children,
}: {
  value: string;
  children: (controls: DragControls) => ReactNode;
}) {
  const controls = useDragControls();
  return (
    <Reorder.Item
      value={value}
      as="div"
      className="section-card"
      dragListener={false}
      dragControls={controls}
      style={{ position: "relative" }}
      whileDrag={{
        scale: 1.025,
        boxShadow: "0 12px 30px rgba(15, 23, 42, 0.18)",
        zIndex: 30,
      }}
      transition={{ type: "spring", stiffness: 550, damping: 38, mass: 0.6 }}
    >
      {children(controls)}
    </Reorder.Item>
  );
}
