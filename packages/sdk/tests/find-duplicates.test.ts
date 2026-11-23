import { PhototologyClient } from '../src';

const mockFetch = jest.fn() as jest.MockedFunction<typeof fetch>;
global.fetch = mockFetch;

const BODY = {
  groups: [{ members: ['a', 'b'], pairs: [{ a: 'a', b: 'b', exact: false, pHashDistance: 4, dHashDistance: 6 }] }],
  imagesProcessed: 2,
  imagesFailed: [],
  thresholds: { pHashMaxDistance: 10, dHashMaxDistance: 10 },
  requestId: 'req_1',
};

describe('client.findDuplicates (draft)', () => {
  beforeEach(() => mockFetch.mockReset());

  it('POSTs /v2/duplicates with snake_case base64 and returns groups', async () => {
    mockFetch.mockResolvedValueOnce(
      new Response(JSON.stringify(BODY), { status: 200, headers: { 'content-type': 'application/json' } }),
    );
    const client = new PhototologyClient({ apiKey: 'pt_test_abc' });
    const res = await client.findDuplicates({ imagesBase64: ['AAA', 'BBB'], ids: ['a', 'b'], pHashMaxDistance: 8 });
    expect(res.groups[0].members).toEqual(['a', 'b']);
    const [url, init] = mockFetch.mock.calls[0];
    expect(String(url)).toMatch(/\/v2\/duplicates$/);
    expect((init as RequestInit).method).toBe('POST');
    expect(JSON.parse(String((init as RequestInit).body))).toEqual({
      images_base64: ['AAA', 'BBB'],
      ids: ['a', 'b'],
      pHashMaxDistance: 8,
    });
  });
});
