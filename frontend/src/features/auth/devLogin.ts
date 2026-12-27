const localHostnames = new Set(["localhost", "127.0.0.1", "[::1]"]);

type DevLoginEnv = Pick<ImportMetaEnv, "DEV" | "VITE_DEV_LOGIN_USERNAME" | "VITE_DEV_LOGIN_PASSWORD">;

export function devLoginDefaults(env: DevLoginEnv = import.meta.env, hostname: string = window.location.hostname) {
  if (!env.DEV || !localHostnames.has(hostname)) {
    return { username: "", password: "" };
  }
  return { username: env.VITE_DEV_LOGIN_USERNAME ?? "", password: env.VITE_DEV_LOGIN_PASSWORD ?? "" };
}
