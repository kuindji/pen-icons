const { x } = require("@app/x");
const Cal = require("pen-icons/react/lucide/calendar").default;

test("the project's resolver and Pen Icons' both resolve", () => {
    expect(x).toBe("from @app/x");
    expect(typeof Cal).toBe("function");
});
