// Lucide and custom icons on the server; Tabler's heart only in the client, loaded by a client-only dynamic import.
import Cal from "pen-icons/react/lucide/calendar";
import Ring from "pen-icons/react/custom/ring";
import HeartLoader from "./heart-loader.jsx";

export default function Page() {
    return (
        <main>
            <div data-case="calendar">
                <Cal />
            </div>
            <div data-case="ring">
                <Ring />
            </div>
            <HeartLoader />
        </main>
    );
}
