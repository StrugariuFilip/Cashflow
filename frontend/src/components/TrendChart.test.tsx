import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";

import TrendChart from "./TrendChart";

test("the tooltip follows the pointer to the nearest point", () => {
  render(<TrendChart xs={[0, 0.5, 1]} slots={2} lines={[{ color: "red", values: [10, -20, 30] }]} labels={[]} ariaLabel="Balance" emptyMessage="Empty" describe={(index) => ({ title: `Day ${index + 1}`, value: String([10, -20, 30][index]) })} />);
  const chart = screen.getByRole("slider", { name: "Balance" });
  vi.spyOn(chart, "getBoundingClientRect").mockReturnValue({ left: 100, width: 200 } as DOMRect);

  fireEvent.pointerMove(chart, { clientX: 215 });
  expect(chart).toHaveAttribute("aria-valuetext", "Day 2: -20");
  fireEvent.keyDown(chart, { key: "ArrowRight" });
  expect(chart).toHaveAttribute("aria-valuetext", "Day 3: 30");
});

test("a fitted scale shows the lowest and highest value", () => {
  render(<TrendChart xs={[0, 1]} slots={1} lines={[{ color: "red", values: [980, 1000] }]} labels={[]} ariaLabel="Balance" emptyMessage="Empty" axisFormat={String} describe={() => ({ title: "", value: "" })} />);
  expect(screen.getByText("1000")).toHaveStyle({ top: "0%" });
  expect(screen.getAllByText("980")[0]).toHaveStyle({ top: "100%" });
});

test("periods without data are not connected, but can be selected", () => {
  const onSelect = vi.fn();
  const { container } = render(<TrendChart xs={[1 / 8, 3 / 8, 7 / 8]} slots={4} lines={[{ color: "red", values: [1, 2, 3] }]} labels={["Mon", "Tue", "Wed", "Thu"].map((text, index) => ({ text, x: (index + 0.5) / 4 }))} ariaLabel="Income" emptyMessage="Empty" describe={() => ({ title: "", value: "" })} onSelect={onSelect} />);
  expect(container.querySelector("path")?.getAttribute("d")?.replace(/[^ML]/g, "")).toBe("MLM");

  const chart = screen.getByRole("slider");
  vi.spyOn(chart, "getBoundingClientRect").mockReturnValue({ left: 0, width: 400 } as DOMRect);
  fireEvent.click(chart, { clientX: 250 });
  fireEvent.click(screen.getByRole("button", { name: "Tue" }));
  expect(onSelect.mock.calls).toEqual([[2], [1]]);
});
