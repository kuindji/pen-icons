import { Text, View } from "react-native";
import * as cases from "./src/cases-native.js";

export default function App() {
    const { calendar: Calendar, calendar16: Calendar16, ring: Ring, heart: Heart } = cases;
    return (
        <View>
            <Calendar />
            <Calendar16 size={16} />
            <Ring />
            <Heart />
            <Text>{cases.svg}</Text>
            <Text>{cases.svg16}</Text>
            <Text>{String(cases.sameModule)}</Text>
        </View>
    );
}
