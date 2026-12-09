export function appendElement<K extends keyof HTMLElementTagNameMap>(
  parent: HTMLElement,
  tag: K,
): HTMLElementTagNameMap[K] {
  const child = parent.ownerDocument.createElement(tag);
  parent.appendChild(child);
  return child;
}
