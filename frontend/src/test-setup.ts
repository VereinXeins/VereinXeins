import "@testing-library/jest-dom/vitest";

// jsdom has no layout, so there is nothing to scroll.
window.scrollTo = () => {};
Element.prototype.scrollIntoView = () => {};
