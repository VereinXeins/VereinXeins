import "@testing-library/jest-dom/vitest";

// jsdom has no layout, so the router has nothing to scroll.
window.scrollTo = () => {};
