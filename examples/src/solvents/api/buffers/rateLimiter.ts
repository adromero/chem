export function rateLimiter(
  next: () => Promise<void>,
): Promise<void> {
  // TODO: implement
  return next();
}
