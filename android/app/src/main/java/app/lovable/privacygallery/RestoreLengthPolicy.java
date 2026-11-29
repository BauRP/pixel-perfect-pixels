package app.lovable.privacygallery;

/** JSON integers arrive as Integer or Long depending on their magnitude.
 * Never mistake a present malformed length for the legacy omitted option. */
final class RestoreLengthPolicy {
    private RestoreLengthPolicy() {}

    static long requirePositiveLength(Object value) {
        if (!(value instanceof Number)) throw new IllegalArgumentException("Invalid restore length");
        double numeric = ((Number) value).doubleValue();
        if (Double.isNaN(numeric) || Double.isInfinite(numeric) || numeric <= 0
                || numeric > 9007199254740991d || numeric != Math.floor(numeric))
            throw new IllegalArgumentException("Invalid restore length");
        return (long) numeric;
    }
}
