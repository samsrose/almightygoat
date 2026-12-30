/** Full-screen title art. The file lives in `public/` so Vite serves it as-is. */
export function TitleBackdrop() {
  return (
    <img
      className="mb-title-backdrop"
      src="/backdrop.png"
      alt=""
      aria-hidden="true"
      draggable={false}
    />
  )
}
