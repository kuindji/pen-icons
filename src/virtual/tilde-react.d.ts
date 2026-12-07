// Declares the `~pen-icons/react/<pack>/<name>` alias. Add "pen-icons/tilde/react" to tsconfig `types`.
declare module "~pen-icons/react/*" {
    import type { PenIcon } from "pen-icons/types/react";
    const Icon: PenIcon;
    export default Icon;
}
