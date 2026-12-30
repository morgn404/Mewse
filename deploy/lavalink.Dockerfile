FROM eclipse-temurin:21-jre
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /opt/lavalink
COPY deploy/lavalink.sh ./
RUN bash lavalink.sh --download-only && chown -R 10001:10001 /opt/lavalink
COPY deploy/application.yml ./
USER 10001:10001
EXPOSE 4141
CMD ["java", "-jar", "Lavalink.jar"]
