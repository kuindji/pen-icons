// What Turbopack serves (listed icons, no svg queries): the shared cases, rendered.
import * as cases from "./cases.mjs";

export default function Page() {
    const { calendar: Cal, ring: Ring, heart: Heart } = cases;
    return (
        <main>
            <div data-case="calendar">
                <Cal />
            </div>
            <div data-case="calendar16">
                <Cal size={16} />
            </div>
            <div data-case="calendarAnimated">
                <Cal animate />
            </div>
            <div data-case="ring">
                <Ring />
            </div>
            <div data-case="heart">
                <Heart />
            </div>
            <div data-case="sameModule">{String(cases.sameModule)}</div>
            <div data-case="svg" dangerouslySetInnerHTML={{ __html: cases.svg }} />
        </main>
    );
}
