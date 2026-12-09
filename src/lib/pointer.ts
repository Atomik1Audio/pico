/** Pointer capture that never throws (e.g. a pointer that already ended). */
export function capture(el: Element, pointerId: number) {
  try {
    el.setPointerCapture(pointerId);
  } catch {
    // dragging still works while the pointer stays over the control
  }
}
