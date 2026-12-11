-- Region as its own brand-level category (separate from the free-text AVA in brands.region).
-- brands.region        = AVA / sub-region, free text (e.g. 'Rutherford, Napa Valley'), unchanged.
-- brands.region_group  = controlled market region used for filtering and region-vs-region comparison.
-- NULL region_group = not yet assigned (shown as "Unassigned" in the app).

alter table public.brands add column if not exists region_group text;
alter table public.brands drop constraint if exists brands_region_group_check;
alter table public.brands add constraint brands_region_group_check check (region_group is null or region_group in
  ('Napa Valley','Sonoma County','Other California','Oregon','Washington','Other US','International','Non-winery'));
create index if not exists brands_region_group_idx on public.brands(region_group);

-- 1) Derive from the existing AVA text where there is one. Order matters; first match wins (multi-region brands take their first-listed region).
update public.brands set region_group = case
  when region ~* 'champagne, france' then 'International'
  when region ~* 'virginia|new york' then 'Other US'
  when region ~* '^napa|napa valley|carneros, napa|st\. helena|rutherford|stags leap|calistoga|yountville|mount veeder|oak knoll|pritchard' then 'Napa Valley'
  when region ~* 'sonoma|russian river|dry creek|alexander valley|chalk hill|healdsburg|geyserville|green valley' then 'Sonoma County'
  when region ~* 'willamette|dundee' then 'Oregon'
  when region ~* 'columbia valley|walla walla|washington' then 'Washington'
  when region ~* 'paso robles|livermore|california' then 'Other California'
  end
where region is not null and region_group is null;

-- 2) Non-winery advertisers
update public.brands b set region_group = 'Non-winery'
from public.parent_companies p
where p.id = b.parent_id and p.name = 'Non-winery advertisers' and b.region_group is null;

-- 3) Brands with no region text: assigned from publicly known home region. REVIEW these.
update public.brands b set region_group = v.g
from (values
    ('Banshee Wines','Sonoma County'),
    ('Beckmen Vineyards','Other California'),
    ('Brave & Maiden Estate','Other California'),
    ('Calera Wine Company','Other California'),
    ('Cambria','Other California'),
    ('Caymus','Napa Valley'),
    ('Cathedral Ridge Winery','Oregon'),
    ('Chalone Vineyard','Other California'),
    ('Chamisal Vineyards','Other California'),
    ('D''Agostini Wines','Other California'),
    ('Decoy','Sonoma County'),
    ('Dom Pérignon','International'),
    ('Duckhorn Vineyards','Napa Valley'),
    ('The Duckhorn Collection','Napa Valley'),
    ('Enkidu Wines','Sonoma County'),
    ('Far Niente','Napa Valley'),
    ('Firestone Vineyard','Other California'),
    ('Folktale Winery & Vineyards','Other California'),
    ('Frog''s Leap','Napa Valley'),
    ('Freemark Abbey','Napa Valley'),
    ('French Bloom','International'),
    ('Gérard Bertrand','International'),
    ('Goldeneye Winery','Other California'),
    ('Heitz Cellar','Napa Valley'),
    ('Imagery Estate Winery','Sonoma County'),
    ('JUSTIN Vineyards & Winery','Other California'),
    ('Kosta Browne','Sonoma County'),
    ('Kunde Family Winery','Sonoma County'),
    ('LangeTwins Family Winery','Other California'),
    ('McGrail Vineyards','Other California'),
    ('Penfolds','International'),
    ('Ridge Vineyards','Other California'),
    ('Robert Mondavi','Napa Valley'),
    ('Robert Mondavi Winery','Napa Valley'),
    ('Roth Estate','Sonoma County'),
    ('Saldo','Napa Valley'),
    ('Scheid Vineyards','Other California'),
    ('Scott Harvey Wines','Other California'),
    ('Sebastiani Vineyards & Winery','Sonoma County'),
    ('Seven Hills Winery','Washington'),
    ('Silverado Vineyards','Napa Valley'),
    ('Sonoma Coast Vineyards','Sonoma County'),
    ('St. Francis Winery','Sonoma County'),
    ('Trinchero Family Estates','Napa Valley')
) as v(name, g)
where b.name = v.name and b.region_group is null;
