import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, expect, vi } from "vitest";
import { unmatched } from "./mockServer";

afterEach(() => {
  cleanup();
  const offen = unmatched.splice(0);
  expect(offen, "Anfragen ohne Mock").toEqual([]);
  localStorage.clear();
  vi.unstubAllGlobals();
});
