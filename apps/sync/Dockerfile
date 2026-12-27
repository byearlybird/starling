# Packages the executable that release.yml has just built, from the folder it's in.
FROM debian:stable-slim
LABEL org.opencontainers.image.source=https://github.com/byearlybird/sync
COPY starling-linux-x64 /usr/local/bin/starling
# ONCE expects port 80 and /storage. Without a volume there, the users are lost with the container.
ENV PORT=80
WORKDIR /storage
CMD ["starling", "serve"]
