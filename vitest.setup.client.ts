/** Cleanup is manual because `globals` is off. */

import { afterEach } from "vitest";
import { cleanup } from "@testing-library/react";

afterEach(() => cleanup());
