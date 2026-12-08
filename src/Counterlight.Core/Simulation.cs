namespace Counterlight.Core;

internal static class Simulation
{
    internal static int ObservePacked(World world, Probe probe, int width)
    {
        var ring = width == 64 ? ulong.MaxValue : (1UL << width) - 1;
        var row = 0UL;
        for (var cell = 0; cell < width; cell++)
            row |= (ulong)(world.Initial[cell] - '0') << cell;
        foreach (var edit in probe.Edits)
        {
            var bit = 1UL << edit.Cell;
            row = (row & ~bit) | ((ulong)edit.Value << edit.Cell);
        }

        for (var tick = 0; tick < probe.Tick; tick++)
        {
            var left = ((row << 1) | (row >> (width - 1))) & ring;
            var right = (row >> 1) | ((row & 1UL) << (width - 1));
            var next = 0UL;
            for (var pattern = 0; pattern < 8; pattern++)
            {
                if ((world.Rule & (1 << pattern)) == 0)
                    continue;
                next |= ((pattern & 4) == 0 ? ~left : left) &
                        ((pattern & 2) == 0 ? ~row : row) &
                        ((pattern & 1) == 0 ? ~right : right);
            }
            row = next & ring;
        }
        return (int)((row >> probe.Cell) & 1UL);
    }

    internal static int ObserveScalar(World world, Probe probe, int width) =>
        RunScalar(world, probe, width, null);

    internal static string[] Trace(World world, Probe probe, int width)
    {
        var rows = new string[probe.Tick + 1];
        RunScalar(world, probe, width, rows);
        return rows;
    }

    private static int RunScalar(World world, Probe probe, int width, string[]? rows)
    {
        var row = world.Initial.Select(bit => bit - '0').ToArray();
        var next = new int[width];
        foreach (var edit in probe.Edits)
            row[edit.Cell] = edit.Value;

        if (rows is not null)
            rows[0] = AsTape(row);

        for (var tick = 0; tick < probe.Tick; tick++)
        {
            for (var cell = 0; cell < width; cell++)
            {
                var neighborhood = 4 * row[(cell + width - 1) % width] +
                    2 * row[cell] + row[(cell + 1) % width];
                next[cell] = (world.Rule >> neighborhood) & 1;
            }
            (row, next) = (next, row);
            if (rows is not null)
                rows[tick + 1] = AsTape(row);
        }

        return row[probe.Cell];
    }

    private static string AsTape(int[] row)
    {
        return string.Create(row.Length, row, (chars, bits) =>
        {
            for (var index = 0; index < bits.Length; index++)
                chars[index] = (char)('0' + bits[index]);
        });
    }
}
