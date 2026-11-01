/**
 * Unit — useIdleTimeout (Fase N, F2): default 0 ⇒ off sin listeners; >0 ⇒
 * signOut a /login?reason=idle al expirar; actividad reinicia el timer
 * (throttle 1s); unmount limpia.
 * @jest-environment jsdom
 */
import { act, renderHook } from "@testing-library/react";
import { signOut } from "next-auth/react";
import { useIdleTimeout } from "@/hooks/useIdleTimeout";

jest.mock("next-auth/react", () => ({ signOut: jest.fn() }));

const ENV_KEY = "NEXT_PUBLIC_IDLE_TIMEOUT_MINUTES";

describe("useIdleTimeout", () => {
  const original = process.env[ENV_KEY];

  beforeEach(() => {
    jest.useFakeTimers();
    (signOut as jest.Mock).mockClear();
    delete process.env[ENV_KEY];
  });

  afterEach(() => {
    jest.useRealTimers();
    if (original === undefined) delete process.env[ENV_KEY];
    else process.env[ENV_KEY] = original;
  });

  it("default (0 / sin env) ⇒ off: cero timers, sin signOut", () => {
    renderHook(() => useIdleTimeout());
    expect(jest.getTimerCount()).toBe(0);
    act(() => {
      jest.advanceTimersByTime(60 * 60_000);
    });
    expect(signOut).not.toHaveBeenCalled();
  });

  it("env no numérica o ≤0 ⇒ off", () => {
    process.env[ENV_KEY] = "no-numerica";
    renderHook(() => useIdleTimeout());
    expect(jest.getTimerCount()).toBe(0);

    process.env[ENV_KEY] = "-5";
    const { unmount } = renderHook(() => useIdleTimeout());
    expect(jest.getTimerCount()).toBe(0);
    unmount();
  });

  it("5 minutos sin actividad ⇒ signOut con redirectTo", () => {
    process.env[ENV_KEY] = "5";
    renderHook(() => useIdleTimeout());

    act(() => {
      jest.advanceTimersByTime(5 * 60_000 - 1);
    });
    expect(signOut).not.toHaveBeenCalled();

    act(() => {
      jest.advanceTimersByTime(1);
    });
    expect(signOut).toHaveBeenCalledTimes(1);
    expect(signOut).toHaveBeenCalledWith({ redirectTo: "/login?reason=idle" });
  });

  it("actividad del usuario reinicia el timer", () => {
    process.env[ENV_KEY] = "5";
    renderHook(() => useIdleTimeout());

    act(() => {
      jest.advanceTimersByTime(4 * 60_000);
      window.dispatchEvent(new Event("keydown"));
      jest.advanceTimersByTime(4 * 60_000);
    });
    expect(signOut).not.toHaveBeenCalled();

    act(() => {
      jest.advanceTimersByTime(60_000);
    });
    expect(signOut).toHaveBeenCalledTimes(1);
  });

  it("unmount limpia el timer", () => {
    process.env[ENV_KEY] = "5";
    const { unmount } = renderHook(() => useIdleTimeout());
    unmount();
    expect(jest.getTimerCount()).toBe(0);

    act(() => {
      jest.advanceTimersByTime(10 * 60_000);
    });
    expect(signOut).not.toHaveBeenCalled();
  });
});
