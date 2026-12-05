# Psycho: build the WebAssembly version and serve it as a static site.
# Used by the Coolify deployment of psycho.danceparty.games.

# Psycho's own game data, generated from code by tools/forge (native tool).
FROM python:3.12-slim-bookworm AS forge
RUN apt-get update && apt-get install -y --no-install-recommends g++ make libsdl2-dev \
 && rm -rf /var/lib/apt/lists/* \
 && pip install --no-cache-dir numpy pillow
WORKDIR /src
# Compile the forge from the C++ sources alone, so a change to the Python
# content scripts (maps, art) reuses this layer instead of recompiling.
COPY makefile *.cpp *.h *.CPP *.H ./
COPY RSPiX/ RSPiX/
COPY WishPiX/ WishPiX/
COPY SDL2/ SDL2/
COPY tools/forge/*.cpp tools/forge/*.h tools/forge/
RUN make forge -j"$(nproc)"
COPY . .
RUN python3 tools/forge/build.py --out /data \
 && python3 tools/forge/webgame.py --out /next-data --tmp /.forge-tmp \
 && mkdir -p /out \
 && mv /data/hd /out/hd \
 && tar -czf /out/psycho-original.tar.gz -C /data . \
 && SIZE=$(wc -c < /out/psycho-original.tar.gz | tr -d ' ') \
 && SUM=$(sha256sum /out/psycho-original.tar.gz | cut -c1-16) \
 && printf '{"file":"psycho-original.tar.gz","size":%s,"version":"%s"}\n' "$SIZE" "$SUM" > /out/manifest.json

FROM emscripten/emsdk:7.0.1 AS build
WORKDIR /src
# Fetch and build Emscripten's SDL2 port once, before the parallel make.
RUN embuilder build sdl2
COPY . .
RUN make EMSCRIPTEN=1 -j"$(nproc)" \
 && mkdir -p /out \
 && cp bin-web/psycho.html /out/index.html \
 && cp bin-web/psycho.js bin-web/psycho.wasm bin-web/touch.js bin-web/three.module.min.js /out/ \
 && if [ -f bin-web/psycho.data ]; then cp bin-web/psycho.data /out/; fi

FROM nginx:1.27-alpine
# Node runs the online co-op relay (server/relay.mjs) and the Postal sign-in
# gate (server/postal-gate.mjs) next to nginx.
RUN apk add --no-cache nodejs
COPY server/relay.mjs server/postal-gate.mjs /opt/psycho-relay/
COPY web/nginx.conf /etc/nginx/conf.d/default.conf
# /postal/ stays shut until entrypoint.d/20-psycho-data.sh sets up its sign-in.
RUN printf 'deny all;\n' > /etc/nginx/postal-auth.conf
COPY web/entrypoint.d/ /docker-entrypoint.d/
COPY --from=build /out/ /usr/share/nginx/html/
COPY --from=forge /out/ /usr/share/nginx/html/data/
# Native 3D edition (game/, plain ES modules + three.js) at /next/.
COPY game/ /usr/share/nginx/html/next/
COPY --from=forge /next-data/ /usr/share/nginx/html/next/data/
EXPOSE 80
