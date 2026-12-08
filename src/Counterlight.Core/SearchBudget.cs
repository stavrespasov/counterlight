namespace Counterlight.Core;

internal sealed class SearchLimit : Exception;

internal sealed class SearchBudget(int maximum, CancellationToken token)
{
    internal int Count { get; private set; }

    internal void Visit()
    {
        if ((Count & 255) == 0)
            token.ThrowIfCancellationRequested();
        if (Count >= maximum)
            throw new SearchLimit();
        Count++;
    }
}
