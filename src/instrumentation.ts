// Build the in-memory DB + mock data when the server starts, not on the first page view.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { getDb } = await import("./lib/db");
    await getDb();
  }
}
