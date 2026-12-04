import { afterEach, describe, expect, it } from "vitest";
import { getApiBaseUrl, getDisplayApiBaseUrl } from "../api-client";

const ORIGINAL_API_URL = process.env.NEXT_PUBLIC_API_URL;

afterEach(() => {
  if (ORIGINAL_API_URL === undefined) {
    delete process.env.NEXT_PUBLIC_API_URL;
  } else {
    process.env.NEXT_PUBLIC_API_URL = ORIGINAL_API_URL;
  }
});

describe("api-client URL resolution", () => {
  it("defaults to localhost:4000 when NEXT_PUBLIC_API_URL is undefined", () => {
    delete process.env.NEXT_PUBLIC_API_URL;
    expect(getApiBaseUrl()).toBe("http://localhost:4000");
    expect(getDisplayApiBaseUrl("https://demo.trycloudflare.com")).toBe("http://localhost:4000");
  });

  it("returns empty string for same-origin and empty string modes", () => {
    process.env.NEXT_PUBLIC_API_URL = "same-origin";
    expect(getApiBaseUrl()).toBe("");

    process.env.NEXT_PUBLIC_API_URL = "";
    expect(getApiBaseUrl()).toBe("");
  });

  it("strips trailing slashes from explicit API URLs", () => {
    process.env.NEXT_PUBLIC_API_URL = "https://api.example.com///";
    expect(getApiBaseUrl()).toBe("https://api.example.com");
    expect(getDisplayApiBaseUrl("https://demo.trycloudflare.com")).toBe("https://api.example.com");
  });

  it("resolves display API URL from browserOrigin when running in same-origin mode", () => {
    process.env.NEXT_PUBLIC_API_URL = "same-origin";
    expect(getDisplayApiBaseUrl("https://demo.trycloudflare.com/")).toBe(
      "https://demo.trycloudflare.com",
    );
    expect(getDisplayApiBaseUrl("")).toBe("http://localhost:8080");
  });
});
