import { beforeEach, describe, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ setting: vi.fn(), find: vi.fn(), create: vi.fn(), send: vi.fn() }));
vi.mock("@/lib/db/prisma", () => ({ prisma: { siteSetting: { findUnique: m.setting }, auditLog: { findFirst: m.find, create: m.create } } }));
vi.mock("./send", () => ({ sendSingleSms: m.send }));
import { sendWelcomeSms, welcomeText } from "./welcome";

const on = (text = "{name} خوش آمدید") => m.setting.mockResolvedValue({ value: JSON.stringify({ enabled: true, text }) });

describe("welcome SMS", () => {
  beforeEach(() => { vi.clearAllMocks(); m.find.mockResolvedValue(null); m.create.mockResolvedValue({}); m.send.mockResolvedValue(true); });

  it("fills the name and falls back when it is missing", () => {
    expect(welcomeText("{name} سلام", "  سارا ")).toBe("سارا سلام");
    expect(welcomeText("{name} سلام", null)).toBe("کاربر سلام");
  });

  it("sends once to an Iranian mobile when enabled", async () => {
    on();
    expect(await sendWelcomeSms({ id: "u1", name: "علی", phone: "+989121234567" })).toBe(true);
    expect(m.send).toHaveBeenCalledWith("09121234567", "علی خوش آمدید");
    expect(m.create).toHaveBeenCalledWith({ data: { actorId: "SYSTEM", action: "sms.welcome", targetId: "u1" } });
  });

  it("does nothing when off, for non-Iranian numbers, or when already sent", async () => {
    m.setting.mockResolvedValue(null);
    expect(await sendWelcomeSms({ id: "u1", phone: "09121234567" })).toBe(false);
    on();
    expect(await sendWelcomeSms({ id: "u2", phone: "+491701234567" })).toBe(false);
    expect(await sendWelcomeSms({ id: "u3", phone: null })).toBe(false);
    m.find.mockResolvedValue({ id: "x" });
    expect(await sendWelcomeSms({ id: "u4", phone: "09121234567" })).toBe(false);
    expect(m.send).not.toHaveBeenCalled();
  });

  it("never throws when sending fails", async () => {
    on(); m.send.mockRejectedValue(new Error("down"));
    expect(await sendWelcomeSms({ id: "u5", phone: "09121234567" })).toBe(false);
  });
});
