import type { AuthContext } from "../interfaces/AuthContext";

export function authGuard(
  next: () => Promise<void>,
): Promise<void> {
  // TODO: implement
  return next();
}
