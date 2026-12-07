"use client";
// The Client Component of page.notice.tmpl.jsx: the heart is imported only here, never rendered on the server.
import dynamic from "next/dynamic";

const Heart = dynamic(() => import("pen-icons/react/tabler-filled/heart"), { ssr: false });

export default function HeartLoader() {
    return <Heart />;
}
