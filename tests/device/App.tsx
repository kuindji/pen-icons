// The device fixture: per style, its name and two bands (light and dark), each fixture icon at 16, 24 and 48.
import { SafeAreaView, ScrollView, StyleSheet, Text, View } from "react-native";
import { FIXTURE } from "./icons/index";

const BANDS = [
    { bg: "#fff", ink: "#1c1c1c" },
    { bg: "#17181b", ink: "#ececec" },
];
const SIZES = [16, 24, 48];

export default function App() {
    return (
        <SafeAreaView style={styles.root}>
            <ScrollView>
                {FIXTURE.map(({ style, icons }) => (
                    <View key={style}>
                        <Text style={styles.title}>{style}</Text>
                        {BANDS.map((band) => (
                            <View key={band.bg} style={[styles.band, { backgroundColor: band.bg }]}>
                                {icons.map(({ name, Icon }) => (
                                    <View key={name} style={styles.cell}>
                                        {SIZES.map((size) => (
                                            <Icon key={size} size={size} color={band.ink} />
                                        ))}
                                    </View>
                                ))}
                            </View>
                        ))}
                    </View>
                ))}
            </ScrollView>
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    root: { flex: 1, backgroundColor: "#f4f4f1" },
    title: {
        fontSize: 15,
        fontWeight: "600",
        marginHorizontal: 12,
        marginTop: 12,
        marginBottom: 4,
    },
    band: { flexDirection: "row", flexWrap: "wrap", paddingVertical: 6, paddingHorizontal: 6 },
    cell: { flexDirection: "row", alignItems: "flex-end", gap: 6, padding: 6, width: "50%" },
});
