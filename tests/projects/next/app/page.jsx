import Cal from "pen-icons/react/lucide/calendar";
import CalTilde from "~pen-icons/react/lucide/calendar";

export default function Page() {
    return (
        <main>
            <div data-case="calendar">
                <Cal />
            </div>
            <div data-case="calendar16">
                <CalTilde size={16} />
            </div>
            <p data-case="sameModule">{String(Cal === CalTilde)}</p>
        </main>
    );
}
