// @vitest-environment happy-dom
import { expect, it, vi } from "vitest";
import { Tabs } from "@/components/ui/tabs";
import { TIP_DELAY_MS, TIP_WARM_MS } from "@/components/ui/tooltip";
import { act, fireEvent, render, screen } from "../helpers/dom";

const TABS = [
  { id: "a", label: "Text" },
  { id: "b", label: "Media" },
  { id: "c", label: "Captions" },
  { id: "d", label: "Brand kit" },
];

it("wraps onto more rows with wrap, its tabs never cut off; without it, a row of tabs that truncate", () => {
  const { unmount } = render(<Tabs label="Add" value="a" tabs={TABS} onChange={() => {}} compact wrap />);
  expect(screen.getByRole("tablist").classList.contains("flex-wrap")).toBe(true);
  for (const tab of screen.getAllByRole("tab")) expect(tab.classList.contains("truncate")).toBe(false);
  unmount();

  render(<Tabs label="Add" value="a" tabs={TABS} onChange={() => {}} compact />);
  expect(screen.getByRole("tablist").classList.contains("flex-wrap")).toBe(false);
  for (const tab of screen.getAllByRole("tab")) expect(tab.classList.contains("truncate")).toBe(true);
});

it("the arrow keys move along the tabs across a wrap, in order", () => {
  const onChange = vi.fn();
  render(<Tabs label="Add" value="b" tabs={TABS} onChange={onChange} compact wrap />);
  fireEvent.keyDown(screen.getByRole("tab", { name: "Media" }), { key: "ArrowRight" });
  expect(onChange).toHaveBeenLastCalledWith("c");
  fireEvent.keyDown(screen.getByRole("tab", { name: "Captions" }), { key: "ArrowRight" });
  expect(onChange).toHaveBeenLastCalledWith("d");
  fireEvent.keyDown(screen.getByRole("tab", { name: "Brand kit" }), { key: "ArrowRight" });
  expect(onChange).toHaveBeenLastCalledWith("a");
});

// A row of icon tabs whose names are hidden where the row is narrow (by the caller's stylesheet; here by hand).
function iconTabs(namesHidden: boolean) {
  const tabs = TABS.map((tab) => ({ ...tab, icon: <svg /> }));
  render(<Tabs label="Add" value="a" tabs={tabs} onChange={() => {}} dense />);
  if (namesHidden) for (const name of document.querySelectorAll<HTMLElement>("[data-tab-label]")) name.style.display = "none";
}
const tips = () => [...document.querySelectorAll("[data-tooltip]")].map((t) => t.textContent);
const rest = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

it("an icon tab whose name is hidden shows its name in the editor's own tooltip, as an icon button does, and no title", () => {
  vi.useFakeTimers();
  try {
    vi.advanceTimersByTime(TIP_WARM_MS * 10);
    iconTabs(true);
    const media = screen.getByRole("tab", { name: "Media" });
    fireEvent.pointerEnter(media);
    expect(tips()).toEqual([]);
    rest(TIP_DELAY_MS);
    expect(tips()).toEqual(["Media"]);
    // Drawn inside the tab, out of a screen reader's way: the tab is still named once, by its label.
    const tip = document.querySelector("[data-tooltip]") as HTMLElement;
    expect(tip.parentElement).toBe(media);
    expect(tip.getAttribute("aria-hidden")).toBe("true");
    expect(screen.getByRole("tab", { name: "Media" })).toBe(media);
    expect(media.title).toBe("");
    // It goes when the pointer leaves, on a press and on Escape.
    fireEvent.pointerLeave(media);
    expect(tips()).toEqual([]);
    fireEvent.pointerEnter(media);
    rest(TIP_DELAY_MS);
    fireEvent.pointerDown(media);
    expect(tips()).toEqual([]);
    fireEvent.pointerEnter(screen.getByRole("tab", { name: "Brand kit" }));
    rest(TIP_DELAY_MS);
    expect(tips()).toEqual(["Brand kit"]);
    fireEvent.keyDown(screen.getByRole("tab", { name: "Brand kit" }), { key: "Escape" });
    expect(tips()).toEqual([]);
  } finally {
    vi.useRealTimers();
  }
});

it("an icon tab shows its name in a tooltip when reached with the keyboard while the name is hidden", () => {
  iconTabs(true);
  const text = screen.getByRole("tab", { name: "Text" });
  const matches = text.matches.bind(text);
  vi.spyOn(text, "matches").mockImplementation((selector: string) => (selector === ":focus-visible" ? true : matches(selector)));
  fireEvent.focus(text);
  expect(tips()).toEqual(["Text"]);
  fireEvent.blur(text);
  expect(tips()).toEqual([]);
});

it("an icon tab whose name shows has no tooltip, and nor does a tab without an icon", () => {
  vi.useFakeTimers();
  try {
    vi.advanceTimersByTime(TIP_WARM_MS * 10);
    iconTabs(false);
    fireEvent.pointerEnter(screen.getByRole("tab", { name: "Media" }));
    rest(TIP_DELAY_MS * 4);
    expect(tips()).toEqual([]);
    document.body.innerHTML = "";
    render(<Tabs label="Add" value="a" tabs={TABS} onChange={() => {}} compact />);
    fireEvent.pointerEnter(screen.getByRole("tab", { name: "Media" }));
    rest(TIP_DELAY_MS * 4);
    expect(tips()).toEqual([]);
  } finally {
    vi.useRealTimers();
  }
});
