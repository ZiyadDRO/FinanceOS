/** Next.js calls this once when the server starts. */
export async function register() {
  // The import has to sit inside the check: it's how the build knows to leave it out of the middleware.
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startBackground } = await import("./lib/background");
    startBackground();
  }
}
