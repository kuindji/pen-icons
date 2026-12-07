// Declares the `~pen-icons/react-native/<pack>/<name>` alias. Add "pen-icons/tilde/react-native" to tsconfig `types`.
declare module "~pen-icons/react-native/*" {
    import type { PenIcon } from "pen-icons/types/react-native";
    const Icon: PenIcon;
    export default Icon;
}
