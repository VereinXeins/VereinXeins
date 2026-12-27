import type { Error as ApiErrorBody } from "./gen";

export function isApiError(err: unknown): err is ApiErrorBody {
  return typeof err === "object" && err !== null && "code" in err && "message" in err;
}

export function hasErrorCode(err: unknown, code: string): boolean {
  return isApiError(err) && err.code === code;
}

// Cached data survives a failed refetch. It must not once the server denies access to it.
export function dataWhileAllowed<T>({ data, error }: { data: T | undefined; error: unknown }): T | undefined {
  return hasErrorCode(error, "not_found") || hasErrorCode(error, "forbidden") ? undefined : data;
}

export function errorMessage(err: unknown): string {
  if (isApiError(err)) {
    return err.message;
  }
  return "Der Server ist gerade nicht erreichbar. Bitte versuche es gleich noch einmal.";
}
