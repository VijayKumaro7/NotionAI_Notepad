import { act, render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

describe("Recaptcha script loading", () => {
  beforeEach(() => {
    // The loader keeps its promise in module state, so each test needs a fresh one.
    vi.resetModules();
    document.head.innerHTML = "";
    delete window.grecaptcha;
  });

  it("tries again with a new script after the first one failed to load", async () => {
    const { Recaptcha } = await import("./Recaptcha");
    const onError = vi.fn();

    const first = render(<Recaptcha siteKey="key" onError={onError} />);
    const failed = document.getElementById("recaptcha-script");
    expect(failed).not.toBeNull();

    await act(async () => {
      failed!.dispatchEvent(new Event("error"));
    });
    expect(onError).toHaveBeenCalledWith("Could not load the robot check.");
    first.unmount();
    onError.mockClear();

    // The network is back. A script element the browser has already given up
    // on never fires load or error again, so reusing it would hang silently.
    const renderWidget = vi.fn(() => 1);
    render(<Recaptcha siteKey="key" onError={onError} />);
    const retry = document.getElementById("recaptcha-script");
    expect(retry).not.toBeNull();
    expect(retry).not.toBe(failed);

    window.grecaptcha = {
      ready: cb => cb(),
      render: renderWidget,
      reset: vi.fn(),
      getResponse: () => "",
    };
    await act(async () => {
      retry!.dispatchEvent(new Event("load"));
    });

    expect(renderWidget).toHaveBeenCalledTimes(1);
    expect(onError).not.toHaveBeenCalled();
  });
});
