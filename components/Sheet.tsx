"use client"

import * as React from "react"
import * as SheetPrimitive from "@radix-ui/react-dialog"
import { X } from "lucide-react"
import { useSheetDrag } from "../helpers/useSheetDrag"
import styles from "./Sheet.module.css"

const Sheet = SheetPrimitive.Root

const SheetTrigger = SheetPrimitive.Trigger

const SheetClose = SheetPrimitive.Close

const SheetPortal = SheetPrimitive.Portal

const SheetOverlay = React.forwardRef<
  React.ElementRef<typeof SheetPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof SheetPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <SheetPrimitive.Overlay
    className={`${styles.overlay} ${className ?? ""}`}
    {...props}
    ref={ref}
  />
))
SheetOverlay.displayName = SheetPrimitive.Overlay.displayName

interface SheetContentProps
  extends React.ComponentPropsWithoutRef<typeof SheetPrimitive.Content> {
  side?: "top" | "bottom" | "left" | "right";
  /** Render the sheet into this element instead of document.body. */
  container?: React.ComponentPropsWithoutRef<
    typeof SheetPrimitive.Portal
  >["container"];
  /** Hide the built-in close button (when the sheet draws its own). */
  hideClose?: boolean;
  /** Bottom sheets with their own handle close by dragging it down. Off when the sheet does it itself. */
  dragToClose?: boolean;
}

const SheetContent = React.forwardRef<
  React.ElementRef<typeof SheetPrimitive.Content>,
  SheetContentProps
>(({ side = "right", className, children, container, hideClose, dragToClose = true, ...props }, ref) => {
  const sheet = React.useRef<HTMLDivElement | null>(null)
  const overlay = React.useRef<HTMLDivElement>(null)
  const closer = React.useRef<HTMLButtonElement>(null)
  const drag = useSheetDrag(sheet, overlay, () => closer.current?.click())
  const setRef = React.useCallback(
    (el: HTMLDivElement | null) => {
      sheet.current = el
      if (typeof ref === "function") ref(el)
      else if (ref) ref.current = el
    },
    [ref],
  )
  return (
  <SheetPortal container={container}>
    <SheetOverlay ref={overlay} />
    <SheetPrimitive.Content
      ref={setRef}
      className={`${styles.content} ${styles[side]} ${className ?? ""}`}
      {...props}
    >
      {side === "bottom" && hideClose && dragToClose && (
        <>
          <div className={styles.handle} data-sheet-handle="" aria-hidden="true" {...drag} />
          <SheetPrimitive.Close ref={closer} hidden tabIndex={-1} aria-hidden="true" />
        </>
      )}
      {children}
      {!hideClose && (
        <SheetPrimitive.Close className={styles.close}>
          <X className={styles.closeIcon} />
        </SheetPrimitive.Close>
      )}
    </SheetPrimitive.Content>
  </SheetPortal>
  )
})
SheetContent.displayName = SheetPrimitive.Content.displayName

const SheetHeader = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={`${styles.header} ${className ?? ""}`}
    {...props}
  />
)
SheetHeader.displayName = "SheetHeader"

const SheetFooter = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={`${styles.footer} ${className ?? ""}`}
    {...props}
  />
)
SheetFooter.displayName = "SheetFooter"

const SheetTitle = React.forwardRef<
  React.ElementRef<typeof SheetPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof SheetPrimitive.Title>
>(({ className, ...props }, ref) => (
  <SheetPrimitive.Title
    ref={ref}
    className={`${styles.title} ${className ?? ""}`}
    {...props}
  />
))
SheetTitle.displayName = SheetPrimitive.Title.displayName

const SheetDescription = React.forwardRef<
  React.ElementRef<typeof SheetPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof SheetPrimitive.Description>
>(({ className, ...props }, ref) => (
  <SheetPrimitive.Description
    ref={ref}
    className={`${styles.description} ${className ?? ""}`}
    {...props}
  />
))
SheetDescription.displayName = SheetPrimitive.Description.displayName

export {
  Sheet,
  SheetPortal,
  SheetOverlay,
  SheetTrigger,
  SheetClose,
  SheetContent,
  SheetHeader,
  SheetFooter,
  SheetTitle,
  SheetDescription,
}
