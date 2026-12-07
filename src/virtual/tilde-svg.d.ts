// Declares the `~pen-icons/svg/<pack>/<name>[?query]` alias. Add "pen-icons/tilde/svg" to tsconfig `types`.
declare module "~pen-icons/svg/*" {
    const svg: string;
    export default svg;
}
