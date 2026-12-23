import "@testing-library/jest-dom/vitest";

// jsdom has no layout, so nothing is ever scrolled into view.
globalThis.IntersectionObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
} as never;
