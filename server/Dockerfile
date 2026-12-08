# syntax=docker/dockerfile:1
# One Dockerfile for every Go service. The builder compiles all binaries in a
# single `go build`, so shared dependencies (gRPC, protobuf, pgx, …) compile
# once instead of once per service, and BuildKit cache mounts keep the module
# and build caches between builds. Pick a service with `--target <name>`.

FROM golang:1.27-alpine AS builder
WORKDIR /src
ENV CGO_ENABLED=0
COPY go.mod go.sum ./
RUN --mount=type=cache,target=/go/pkg/mod \
    go mod download
COPY . .
RUN --mount=type=cache,target=/go/pkg/mod \
    --mount=type=cache,target=/root/.cache/go-build \
    go build -trimpath -ldflags="-s -w" -o /out/ ./cmd/...

FROM alpine:3 AS runtime
RUN apk --no-cache add ca-certificates \
    && adduser -D -s /bin/sh appuser
WORKDIR /app

FROM runtime AS gateway
COPY --from=builder --chown=appuser:appuser /out/gateway ./api-gateway
RUN mkdir -p /app/uploads && chown appuser:appuser /app/uploads
USER appuser
EXPOSE 8080
CMD ["./api-gateway"]

FROM runtime AS identity
COPY --from=builder --chown=appuser:appuser /out/identity ./identity-service
COPY --from=builder --chown=appuser:appuser /src/internal/identity/migrations ./internal/identity/migrations
USER appuser
EXPOSE 50051
CMD ["./identity-service"]

FROM runtime AS scripts
COPY --from=builder --chown=appuser:appuser /out/scripts ./scripts-service
COPY --from=builder --chown=appuser:appuser /src/internal/scripts/migrations ./internal/scripts/migrations
USER appuser
EXPOSE 50052
CMD ["./scripts-service"]

FROM runtime AS collab
COPY --from=builder --chown=appuser:appuser /out/collab ./collab-service
COPY --from=builder --chown=appuser:appuser /src/internal/collab/migrations ./internal/collab/migrations
USER appuser
EXPOSE 50053
CMD ["./collab-service"]

FROM runtime AS billing
COPY --from=builder --chown=appuser:appuser /out/billing ./billing-service
COPY --from=builder --chown=appuser:appuser /src/internal/billing/migrations ./internal/billing/migrations
USER appuser
EXPOSE 50054
CMD ["./billing-service"]

FROM runtime AS workspace
COPY --from=builder --chown=appuser:appuser /out/workspace ./workspace-service
COPY --from=builder --chown=appuser:appuser /src/internal/workspace/migrations ./internal/workspace/migrations
USER appuser
EXPOSE 50056
CMD ["./workspace-service"]

FROM runtime AS aisettings
COPY --from=builder --chown=appuser:appuser /out/aisettings ./aisettings-service
COPY --from=builder --chown=appuser:appuser /src/internal/aisettings/migrations ./internal/aisettings/migrations
USER appuser
EXPOSE 50057
CMD ["./aisettings-service"]

FROM runtime AS notifications
COPY --from=builder --chown=appuser:appuser /out/notifications ./notifications-service
COPY --from=builder --chown=appuser:appuser /src/internal/notifications/migrations ./internal/notifications/migrations
USER appuser
EXPOSE 50058
CMD ["./notifications-service"]
