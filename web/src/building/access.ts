import { clearRect, doorRooms, levelPlan, OUTSIDE, storeys, type BuildingPlan } from "./plan";
import { ftIn } from "./dims";

/**
 * Accessibility, for living in a home as people age or with a wheelchair: the main checks of
 * universal design, from the sizes in ICC A117.1 (the accessible-dwelling standard US codes
 * point to). A home doesn't have to meet them unless the law says so (the law layer will); they
 * show where it would be hard to get around.
 *
 * - A door's clear width is about its leaf less 2″ (the stop, and the door's thickness standing
 *   open): 32″ clear, so a 36″ (3′-0″) door, lets a wheelchair through.
 * - A 60″ (1.525 m) circle to turn round in baths and the kitchen.
 * - Halls at least 36″ wide.
 * - On the entry floor, a bath and a room to sleep in, so one level is enough to live on.
 */

export type AccessStatus = "pass" | "watch" | "fail";

export interface AccessCheck {
  id: string;
  label: string;
  status: AccessStatus;
  detail: string;
}

export const ACCESS = { clearDoor: 0.813, leafLess: 0.051, turn: 1.525, hall: 0.914 } as const;

export function accessChecks(plan: BuildingPlan): AccessCheck[] {
  const ground = levelPlan(plan, 0);
  const name = new Map(ground.rooms.map((r) => [r.id, r.name]));
  const out: AccessCheck[] = [];
  const clear = (leaf: number) => leaf - ACCESS.leafLess;

  const doors = ground.openings.filter((o) => o.type === "door" || o.type === "glass_door");
  const entries = doors.filter((o) => doorRooms(ground, o).includes(OUTSIDE));
  const best = Math.max(0, ...entries.map((o) => clear(o.width)));
  out.push({
    id: "entry",
    label: "An entry door a wheelchair fits through",
    status: !entries.length ? "fail" : best >= ACCESS.clearDoor - 1e-6 ? "pass" : "fail",
    detail: !entries.length
      ? "No outside door on the ground floor"
      : `Widest entry about ${ftIn(best)} clear; 32″ is needed (a 3′-0″ door)`,
  });

  const inside = doors.filter((o) => !doorRooms(ground, o).includes(OUTSIDE));
  const narrow = inside.filter((o) => clear(o.width) < ACCESS.clearDoor - 1e-6);
  out.push({
    id: "doors",
    label: "Inside doors 32″ clear",
    status: !inside.length ? "pass" : narrow.length ? "watch" : "pass",
    detail: narrow.length
      ? `${narrow.length} narrower: ${narrow.map((o) => `${ftIn(o.width)} to ${doorRooms(ground, o).map((id) => name.get(id) ?? id).join(" / ")}`).join("; ")}`
      : "Every inside door on the entry floor is a 3′-0″ or wider",
  });

  const wet = ground.rooms.filter((r) => r.type === "bath" || r.type === "kitchen");
  const tight = wet.filter((r) => {
    const c = clearRect(ground, r);
    return Math.min(c.w, c.d) < ACCESS.turn - 1e-6;
  });
  out.push({
    id: "turn",
    label: "A 5 ft turning circle in baths and the kitchen",
    status: !wet.length ? "watch" : tight.length ? "fail" : "pass",
    detail: !wet.length
      ? "No bath or kitchen on the entry floor"
      : tight.length
        ? tight.map((r) => { const c = clearRect(ground, r); return `${r.name} is ${ftIn(Math.min(c.w, c.d))} across`; }).join("; ")
        : "Each has 60″ clear both ways",
  });

  const halls = ground.rooms.filter((r) => r.type === "hall");
  const slim = halls.filter((r) => { const c = clearRect(ground, r); return Math.min(c.w, c.d) < ACCESS.hall - 1e-6; });
  if (halls.length)
    out.push({
      id: "halls",
      label: "Halls 36″ wide",
      status: slim.length ? "fail" : "pass",
      detail: slim.length ? slim.map((r) => `${r.name}: ${ftIn(Math.min(clearRect(ground, r).w, clearRect(ground, r).d))}`).join("; ") : "Every hall is 36″ or wider",
    });

  const bath = ground.rooms.some((r) => r.type === "bath");
  const sleep = ground.rooms.some((r) => r.type === "bedroom" || r.type === "office");
  const dwelling = plan.rooms.some((r) => r.type === "bedroom" || r.type === "living") || storeys(plan) > 1;
  if (dwelling)
    out.push({
      id: "level",
      label: "One floor to live on",
      status: bath && sleep ? "pass" : bath || sleep ? "watch" : "fail",
      detail: bath && sleep ? "A bath and a bedroom (or room that could be one) on the entry floor" : `The entry floor has ${bath ? "a bath but no bedroom or office" : sleep ? "a bedroom but no bath" : "no bath or bedroom"}`,
    });
  return out;
} // prettier-ignore
