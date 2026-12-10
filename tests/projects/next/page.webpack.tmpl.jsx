// What webpack serves: every shared case, rendered, the `?url` asset as an image.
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
            <div data-case="svg16" dangerouslySetInnerHTML={{ __html: cases.svg16 }} />
            <img data-case="url" src={cases.url} alt="" />
        </main>
    );
}
