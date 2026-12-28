import { act, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { useRowSlide } from "../lib/motion";
import { CountUp, ExpandingList, SlideIn, TabIndicator } from "./Motion";

type FakeAnimation = { keyframes: unknown; playState: string; cancel: () => void; onfinish: (() => void) | null };
let animations: FakeAnimation[];

function allowMotion(allowed: boolean) {
  vi.stubGlobal("matchMedia", () => ({ matches: !allowed }));
}

beforeEach(() => {
  animations = [];
  Element.prototype.animate = function animate(keyframes: unknown) {
    const animation: FakeAnimation = { keyframes, playState: "running", cancel() { this.playState = "idle"; }, onfinish: null };
    animations.push(animation);
    return animation as unknown as Animation;
  };
  allowMotion(true);
});

const money = (value: number) => value.toFixed(2);

it("counts to the exact value and gives screen readers only the final one", async () => {
  const { container, rerender } = render(<CountUp value={1234.56} format={money} />);
  expect(screen.getByText("1234.56")).not.toHaveAttribute("aria-hidden");
  expect(screen.getByText("0.00")).toHaveAttribute("aria-hidden", "true");
  await vi.waitFor(() => expect(container.innerHTML).toBe("1234.56"));

  rerender(<CountUp value={-20.1} format={money} />);
  expect(screen.getByText("1234.56")).toHaveAttribute("aria-hidden", "true");
  await vi.waitFor(() => expect(container.innerHTML).toBe("-20.10"));
});

it("shows numbers and lists at once with reduced motion", () => {
  allowMotion(false);
  const rows = ["a", "b", "c", "d"].map((row) => <li key={row}>{row}</li>);
  const { rerender } = render(<><CountUp value={50} /><ExpandingList open>{rows}</ExpandingList></>);
  expect(screen.getByText("50")).toBeInTheDocument();
  rerender(<><CountUp value={70} /><ExpandingList open={false}>{rows}</ExpandingList></>);
  expect(screen.getByText("70")).toBeInTheDocument();
  expect(screen.getAllByRole("listitem")).toHaveLength(3);
  expect(animations).toHaveLength(0);
});

it("slides content in from the side of the new option and continues when interrupted", () => {
  const { container, rerender } = render(<SlideIn order={[0, 2026]}>x</SlideIn>);
  expect(animations).toHaveLength(0);
  rerender(<SlideIn order={[0, 2025]}>x</SlideIn>);
  expect(animations[0].keyframes).toMatchObject([{ transform: "translateX(-12px)" }, { transform: "none" }]);

  (container.firstChild as HTMLElement).style.transform = "translateX(-5px)";
  rerender(<SlideIn order={[1, 3]}>x</SlideIn>);
  expect(animations[0].playState).toBe("idle");
  expect(animations[1].keyframes).toMatchObject([{ transform: "translateX(-5px)" }, { transform: "none" }]);

  animations[1].playState = "finished";
  rerender(<SlideIn order={[2, 1]}>x</SlideIn>);
  expect(animations[2].keyframes).toMatchObject([{ transform: "translateX(12px)" }, { transform: "none" }]);
});

it("keeps the extra rows until the list has closed, unless it is opened again", () => {
  const list = (open: boolean) => <ExpandingList open={open}>{["a", "b", "c", "d", "e"].map((row) => <li key={row}>{row}</li>)}</ExpandingList>;
  const { rerender } = render(list(false));
  expect(screen.getAllByRole("listitem")).toHaveLength(3);
  rerender(list(true));
  rerender(list(false));
  expect(screen.getAllByRole("listitem")).toHaveLength(5);
  rerender(list(true));
  expect(animations[1].playState).toBe("idle");
  act(() => animations[2].onfinish?.());
  expect(screen.getAllByRole("listitem")).toHaveLength(5);

  rerender(list(false));
  act(() => animations[3].onfinish?.());
  expect(screen.getAllByRole("listitem")).toHaveLength(3);
});

it("moves the indicator to the pressed button and hides it when none is pressed", () => {
  vi.spyOn(HTMLElement.prototype, "offsetLeft", "get").mockImplementation(function (this: HTMLElement) { return this.textContent === "B" ? 80 : 4; });
  const group = (value: string) => <div><TabIndicator />{["A", "B"].map((name) => <button key={name} aria-pressed={value === name}>{name}</button>)}</div>;
  const { container, rerender } = render(group("A"));
  const indicator = container.querySelector<HTMLElement>(".tab-indicator");
  expect(indicator?.style.transform).toBe("translate(4px)");
  rerender(group("B"));
  expect(indicator?.style.transform).toBe("translate(80px)");
  rerender(group(""));
  expect(indicator).not.toBeVisible();
});

it("slides the rows that stay and fades in the new ones after a new order", () => {
  function List({ order, rows }: { order: string; rows: string[] }) {
    const { listRef, capture } = useRowSlide<HTMLDivElement>(order);
    return <div ref={listRef}><button onClick={capture}>capture</button>{rows.map((row) => <p key={row} data-row={row}>{row}</p>)}</div>;
  }
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    return { top: this.dataset.row ? [...this.parentElement?.children ?? []].indexOf(this) * 50 : 0 } as DOMRect;
  });
  Element.prototype.getAnimations = () => [];
  const { rerender } = render(<List order="new" rows={["a", "b"]} />);
  screen.getByRole("button").click();
  rerender(<List order="old" rows={["b", "c", "a"]} />);
  expect(animations.map((animation) => (animation.keyframes as Keyframe[])[0])).toEqual([
    { transform: "translateY(50px)", opacity: 1 },
    { transform: "translateY(0px)", opacity: 0 },
    { transform: "translateY(-100px)", opacity: 1 },
  ]);
});
