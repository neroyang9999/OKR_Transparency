import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { QuarterPicker } from "./quarter-picker";

vi.mock("@/components/quarter-calendar", () => ({ useCalendar: () => ({ calendar: null }) }));
const choices = [{ id: "2026-q4", href: "/a", caption: "进行中", phase: "active" as const }, { id: "2026-q3", href: "/b", caption: "已归档", phase: "archived" as const }];
const render = (props: object) => renderToStaticMarkup(<QuarterPicker current="2026-q4" choices={choices} english={false} {...props}/>);

it("shows the phase inside the quarter button, preferring a more precise one", () => {
  expect(render({})).toContain('<small data-phase="active">进行中</small>');
  expect(render({ status: "收尾中" })).toContain('<small data-phase="active">收尾中</small>');
  expect(render({ current: "2026-q3" })).toContain('<small data-phase="archived">已归档</small>');
});
it("leaves the phase to the page in compact and preview headers", () => {
  expect(render({ compact: true })).not.toContain("<small");
  expect(render({ status: null })).not.toContain("<small");
});
