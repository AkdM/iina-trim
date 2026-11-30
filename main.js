// Trim — iOS-style trimming for IINA. Wiring is added in later tasks.
const { menu } = iina;

menu.addItem(menu.item("Trim…", () => {}, { keyBinding: "Meta+t" }));
