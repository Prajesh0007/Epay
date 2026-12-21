import { render, screen, cleanup } from "@testing-library/react";
import { afterEach, describe, it, expect } from "vitest";
import App from "../App";

afterEach(() => {
  cleanup();
  history.replaceState({}, "", "/");
});
describe("NexusPay", () => {
  it("renders payment navigation without browser animation APIs", () => {
    render(<App />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "Paymentsin motion.",
    );
    expect(screen.getByText("Start building")).toHaveAttribute(
      "href",
      "/register",
    );
    expect(screen.getByText("Explore API")).toHaveAttribute(
      "href",
      "#developers",
    );
  });
  it("requires a long password for registration", async () => {
    history.replaceState({}, "", "/register");
    render(<App />);
    expect(await screen.findByLabelText("Password")).toHaveAttribute(
      "minlength",
      "12",
    );
    expect(screen.getByLabelText("Email")).toBeRequired();
  });
});
