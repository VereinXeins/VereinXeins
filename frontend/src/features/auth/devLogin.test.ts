import { devLoginDefaults } from "./devLogin";

const configured = { VITE_DEV_LOGIN_USERNAME: "admin", VITE_DEV_LOGIN_PASSWORD: "admin-passwort" };

describe("devLoginDefaults", () => {
  it("returns the configured login on localhost in development", () => {
    expect(devLoginDefaults({ DEV: true, ...configured }, "localhost")).toEqual({ username: "admin", password: "admin-passwort" });
  });

  it("stays empty when nothing is configured", () => {
    expect(devLoginDefaults({ DEV: true }, "localhost")).toEqual({ username: "", password: "" });
  });

  it("stays empty outside of development builds", () => {
    expect(devLoginDefaults({ DEV: false, ...configured }, "localhost")).toEqual({ username: "", password: "" });
  });

  it("stays empty on other hosts", () => {
    expect(devLoginDefaults({ DEV: true, ...configured }, "ehrenamt.example.org")).toEqual({ username: "", password: "" });
  });
});
